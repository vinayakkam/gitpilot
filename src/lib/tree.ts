// Laying a repository out as a tree that actually branches.
//
// Every Git GUI draws the same picture: parallel vertical lanes, one commit per row, newest at
// the top. That is a list with a drawing down the side of it, and GitPilot already has that list
// in History. This is the other thing you might want to know -- what shape did the work take --
// and the answer is a shape, so it is drawn as one.
//
// The first commit is the root. Following only first parents gives a real tree (a merge's second
// parent is the limb being joined back on, drawn afterwards as a curve), and each node hands its
// children a share of the angle it has to give away, in proportion to how much work hangs off
// them. The result is a trunk that goes more or less straight up carrying the bulk of the
// history, with limbs leaving it at an angle, thinning as they go.

export interface TreeInput {
  hash: string;
  parents: string[];
}

export interface TreePlace {
  x: number;
  y: number;
  /** Commits in this one's subtree, itself included. Sets how thick its limb is drawn. */
  weight: number;
  /** Which limb it belongs to; 0 is the trunk. Used only to pick a colour. */
  limb: number;
  /** Nothing grows above it: a branch tip. */
  tip: boolean;
}

export interface TreeLayout {
  places: Map<string, TreePlace>;
  /** First-parent edges: the limbs themselves. */
  limbs: { from: string; to: string; limb: number; weight: number }[];
  /** Second-parent edges: a limb curving back into the trunk at a merge. */
  joins: { from: string; to: string; limb: number }[];
  width: number;
  height: number;
  limbCount: number;
}

/** Length of one step along a limb, before zoom. */
const LEN = 38;
/** The widest a node will fan its children, in radians. */
const CONE = 1.05;
/** How much the trunk is allowed to wander, so it doesn't look drawn with a ruler. */
const SWAY = 0.05;

/** A small repeatable wobble from a hash, so the same repository always draws the same way. */
function wobble(hash: string): number {
  let h = 0;
  for (let i = 0; i < hash.length; i += 1) h = (h * 31 + hash.charCodeAt(i)) | 0;
  return ((h % 1000) / 1000 - 0.5) * 2;
}

/**
 * Places every commit. `commits` must be newest first, which is what `git log` gives: a child is
 * always seen before its parent, so weights can be added up in one pass.
 */
export function layoutTree(commits: TreeInput[]): TreeLayout {
  const known = new Set(commits.map((c) => c.hash));
  const children = new Map<string, string[]>();
  for (const c of commits) {
    const first = c.parents[0];
    if (!first || !known.has(first)) continue;
    const list = children.get(first);
    if (list) list.push(c.hash);
    else children.set(first, [c.hash]);
  }

  // Newest first means children come before parents, so one forward pass is enough.
  const weight = new Map<string, number>();
  for (const c of commits) {
    let w = 1;
    for (const k of children.get(c.hash) ?? []) w += weight.get(k) ?? 1;
    weight.set(c.hash, w);
  }

  const roots = commits.filter((c) => !c.parents[0] || !known.has(c.parents[0]));
  const places = new Map<string, TreePlace>();
  const limbs: TreeLayout["limbs"] = [];
  const joins: TreeLayout["joins"] = [];
  let nextLimb = 0;

  // Heaviest in the middle, the rest alternating outwards, so the trunk stays near the centre of
  // whatever it is carrying rather than being shoved to one edge.
  const centreOut = (sorted: string[]): string[] => {
    const out: string[] = [];
    sorted.forEach((h, i) => (i % 2 === 0 ? out.push(h) : out.unshift(h)));
    return out;
  };

  interface Pending {
    hash: string;
    x: number;
    y: number;
    angle: number;
    limb: number;
  }

  const stack: Pending[] = roots.map((r, i) => ({
    hash: r.hash,
    // Several roots (a repository with unrelated histories) stand side by side.
    x: i * LEN * 6,
    y: 0,
    angle: -Math.PI / 2,
    limb: nextLimb++,
  }));

  while (stack.length > 0) {
    const node = stack.pop()!;
    // A commit is placed once. `git log` can hand back the same hash twice (a search hit pinned
    // to the front of the page), and a walk that trusted the input would then draw it twice --
    // or, if the input ever described a cycle, never stop at all.
    if (places.has(node.hash)) continue;
    const kids = children.get(node.hash) ?? [];
    places.set(node.hash, {
      x: node.x,
      y: node.y,
      weight: weight.get(node.hash) ?? 1,
      limb: node.limb,
      tip: kids.length === 0,
    });
    if (kids.length === 0) continue;

    const sorted = [...kids].sort((a, b) => (weight.get(b) ?? 1) - (weight.get(a) ?? 1));
    const heaviest = sorted[0]!;
    const ordered = centreOut(sorted);
    const total = sorted.reduce((s, k) => s + (weight.get(k) ?? 1), 0);
    // One child gets no fan at all: a limb with nothing growing off it should look straight.
    const cone = kids.length === 1 ? 0 : CONE;
    let used = 0;

    for (const k of ordered) {
      const share = (weight.get(k) ?? 1) / total;
      const middle = used + share / 2;
      used += share;
      const angle = kids.length === 1 ? node.angle : node.angle + (middle - 0.5) * cone;
      // The wobble moves this one step, and is deliberately not carried into the angle the
      // child hands on: a limb should look drawn by hand, not drift away over a hundred commits.
      const drawn = angle + wobble(k) * SWAY;
      // The heaviest child carries on the same limb; anything else is a new one.
      const limb = k === heaviest ? node.limb : nextLimb++;
      limbs.push({ from: node.hash, to: k, limb, weight: weight.get(k) ?? 1 });
      stack.push({
        hash: k,
        x: node.x + Math.cos(drawn) * LEN,
        y: node.y + Math.sin(drawn) * LEN,
        angle,
        limb,
      });
    }
  }

  // Merges: the limb that was joined back on, drawn from its tip into the merge commit.
  for (const c of commits) {
    for (const p of c.parents.slice(1)) {
      if (!places.has(p) || !places.has(c.hash)) continue;
      joins.push({ from: p, to: c.hash, limb: places.get(p)!.limb });
    }
  }

  // Move everything into positive space and report the size it needs.
  let minX = 0;
  let minY = 0;
  let maxX = 0;
  let maxY = 0;
  for (const p of places.values()) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  for (const [hash, p] of places) places.set(hash, { ...p, x: p.x - minX, y: p.y - minY });

  return {
    places,
    limbs,
    joins,
    width: maxX - minX,
    height: maxY - minY,
    limbCount: nextLimb,
  };
}
