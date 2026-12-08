// Laying a repository out as a tree that looks like a tree.
//
// Every Git GUI draws the same picture: parallel vertical lanes, one commit per row, newest at
// the top. That is a list with a drawing down the side of it, and GitPilot already has that list
// in History. This is the other thing you might want to know -- what shape did the work take --
// and the answer is a shape, so it is drawn as one.
//
// How it works, and why this way:
//
// The first commit is the root at the bottom. Following only first parents gives a real tree (a
// merge's second parent is the limb being joined back on, drawn afterwards as a tendril). Every
// commit is then placed in **polar coordinates measured from the root**: an angle, and a radius
// set by how many first-parent steps it is from the root.
//
// The angle is what keeps the picture legible. Each commit owns an angular wedge, and hands its
// children disjoint sub-wedges of it, shared out by how many branch tips hang off each. Because
// the wedges never overlap and the radius always grows with depth, **two limbs cannot cross** --
// not as a matter of tuning, but as a matter of geometry. The previous layout shared out angles
// without nesting them, which is why its limbs tangled on a busy history.
//
// The organic look is then three things on top of that skeleton: segments that get shorter as
// they go out, the way real growth does; limbs drawn as curves that leave along their parent's
// direction and arrive along their own; and a small repeatable wobble per commit, bounded well
// inside each commit's own wedge so it can never undo the no-crossing guarantee.

export interface TreeInput {
  hash: string;
  parents: string[];
}

export interface TreePlace {
  x: number;
  y: number;
  /** Commits in this one's subtree, itself included. Sets how thick its limb is drawn. */
  weight: number;
  /** Branch tips in this one's subtree. Sets how much of the fan it is given. */
  tips: number;
  /** Which limb it belongs to; 0 is the trunk. Used to pick a colour. */
  limb: number;
  /** Nothing grows above it: a branch tip, where a leaf goes. */
  tip: boolean;
  /** First-parent steps from the root. 0 is the root itself. */
  depth: number;
  /** The direction, in radians, the limb points as it arrives here. Leaves are angled to it. */
  angle: number;
  /** Its first parent, when that parent is in the drawing: for walking back to the root. */
  parent: string | null;
}

export interface TreeLimb {
  from: string;
  to: string;
  limb: number;
  /** The child's subtree size: how thick this segment is drawn. */
  weight: number;
}

export interface TreeLayout {
  places: Map<string, TreePlace>;
  /** First-parent edges: the limbs themselves. */
  limbs: TreeLimb[];
  /** Second-parent edges: a limb curving back into the trunk at a merge. */
  joins: { from: string; to: string; limb: number }[];
  width: number;
  height: number;
  limbCount: number;
  /** The deepest commit's depth, so the caller can shade by age. */
  maxDepth: number;
  /**
   * How much bigger than its base size this tree is drawn, from how much history it holds.
   *
   * A big repository is read zoomed out, and everything shrinks with the zoom: a thousand
   * commits at 35% would be hairlines a pixel apart. Growing the spacing *and* the wood by the
   * same factor keeps the proportions a tree has at any size, and the zoom then decides how
   * much of it is on screen. The caller multiplies its line widths by this.
   */
  scale: number;
}

/** How much bigger than its base size a tree of `commits` commits is drawn. */
export function treeScale(commits: number): number {
  return 1 + Math.min(1.1, Math.log10(commits / 40 + 1));
}

/**
 * How far apart two commits are drawn, and why it isn't one number.
 *
 * A history is mostly straight runs: a hundred commits in a row where nothing happened except
 * more work. Given every one of those the room a branch needs, the picture is a flagpole four
 * thousand pixels tall with a few twigs on it. So a plain commit is a short step and a commit
 * where something happened -- a branch left, a branch came back, somebody put a name on it --
 * gets the full one. The tree then spends its space where there is something to look at, which
 * is the whole reason for drawing it rather than listing it.
 */
const STEP_PLAIN = 14;
const STEP_EVENT = 46;
/** The fan one branch tip is given. More tips mean a wider tree, up to `MAX_SPREAD`. */
const PER_TIP = 0.38;
/**
 * The widest the whole tree will fan. Under half a turn on purpose: a wedge narrower than a
 * straight line is convex, and a straight line drawn between two points inside a convex wedge
 * stays inside it -- which is what makes "subtrees own disjoint wedges" mean "limbs don't
 * cross" rather than merely "limbs usually don't cross".
 */
const MAX_SPREAD = 2.0;
/** How far a branch tip may wander inside its own wedge. Small, and always inside it. */
const SWAY = 0.05;
/**
 * The widest a branch is allowed to swing away from the limb it leaves, measured along the
 * ground rather than in degrees.
 *
 * Angles alone are not enough. Everything is placed at a radius from the root, so the same
 * angle is a few pixels near the bottom of the tree and half the page near the top: a branch
 * leaving the trunk at the hundredth commit would be flung out sideways on an arc longer than
 * the trunk it left. Capping the arc instead means a branch low down spreads wide and a branch
 * high up leaves at a narrow angle and grows up beside the trunk -- which is what branches do.
 */
const ARC_LIMIT = 110;
/**
 * How much of the way a commit moves towards the middle of its own wedge, per step.
 *
 * A limb that jumped straight to the middle of its wedge would leave its parent sideways and
 * then run dead parallel to it, which is a television aerial. Closing a share of the gap each
 * step instead means a branch leaves at an angle and curves upright over the next few commits,
 * the way a branch does. A commit carrying its limb on has no gap to close, so a straight run
 * stays straight.
 */
const EASE = 0.42;
/** How far the whole tree leans as it rises, and how quickly that lean turns over. */
const BEND = 0.055;
const BEND_RATE = 0.085;
/** Clear air between two unrelated histories standing side by side. */
const GROVE_GAP = 70;
/** Straight up the screen. */
const UP = -Math.PI / 2;

/** A small repeatable wobble from a hash, so the same repository always draws the same way. */
function wobble(hash: string): number {
  let h = 0;
  for (let i = 0; i < hash.length; i += 1) h = (h * 31 + hash.charCodeAt(i)) | 0;
  return ((h % 1000) / 1000 - 0.5) * 2;
}

/**
 * How much further out the commits growing from this one sit.
 *
 * `event` is true where something happened here worth the room: a branch left, a branch was
 * merged back in, or the commit carries a name.
 */
export function stepLength(event: boolean, scale = 1): number {
  return (event ? STEP_EVENT : STEP_PLAIN) * scale;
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
    if (!first || !known.has(first) || first === c.hash) continue;
    const list = children.get(first);
    if (list) list.push(c.hash);
    else children.set(first, [c.hash]);
  }

  // Newest first means children come before parents, so one forward pass gives both counts:
  // weight is how many commits hang off here, tips is how many branch ends do.
  const weight = new Map<string, number>();
  const tips = new Map<string, number>();
  for (const c of commits) {
    const kids = children.get(c.hash) ?? [];
    let w = 1;
    let t = 0;
    for (const k of kids) {
      w += weight.get(k) ?? 1;
      t += tips.get(k) ?? 1;
    }
    weight.set(c.hash, w);
    tips.set(c.hash, Math.max(1, t));
  }

  // Commits that joined a branch back in. They are events, and get the room an event gets.
  const merges = new Map<string, boolean>();
  for (const c of commits) if (c.parents.length > 1) merges.set(c.hash, true);

  const roots = commits.filter((c) => !c.parents[0] || !known.has(c.parents[0]) || c.parents[0] === c.hash);
  const places = new Map<string, TreePlace>();
  const limbs: TreeLimb[] = [];
  const joins: TreeLayout["joins"] = [];
  let nextLimb = 0;
  let maxDepth = 0;
  // One phase for the whole drawing, from the oldest commit: the same repository leans the
  // same way every time it is opened.
  const lean = wobble(commits[commits.length - 1]?.hash ?? "") * Math.PI;
  const scale = treeScale(commits.length);

  /**
   * Grows one history from its root into `into`.
   *
   * Every commit owns an angular wedge and hands its children wedges inside it, so two limbs
   * cannot cross. The one rule that makes the picture a tree rather than a tangle of rays is
   * where inside the wedge each child goes: **the child carrying the most work keeps the
   * middle**, and the rest are packed outwards from it, each to whichever side has more room
   * left. That way a commit and the commit it grew into sit at the same angle, so a run of
   * work is a straight limb, and a branch leaving it is the thing that bends.
   *
   * Getting this wrong is not subtle. Share the wedge out in order instead, and the trunk
   * shuffles sideways by a fraction of the wedge every time a branch leaves it; the shuffles
   * all go the same way, and fifty commits later the trunk is lying across the page.
   */
  const grow = (root: TreeInput, into: Map<string, TreePlace>) => {
    const spread = Math.min(MAX_SPREAD, (tips.get(root.hash) ?? 1) * PER_TIP);
    interface Pending {
      hash: string;
      a0: number;
      a1: number;
      depth: number;
      limb: number;
      parent: string | null;
      /** The angle the limb arrived at here, which this commit leaves from. */
      from: number;
      /** How far from the root this commit sits. */
      r: number;
    }
    const stack: Pending[] = [
      {
        hash: root.hash,
        a0: UP - spread / 2,
        a1: UP + spread / 2,
        depth: 0,
        limb: nextLimb++,
        parent: null,
        from: UP,
        r: 0,
      },
    ];

    while (stack.length > 0) {
      const node = stack.pop()!;
      // A commit is placed once. `git log` can hand back the same hash twice (a search hit
      // pinned to the front of the page), and a walk that trusted the input would then draw it
      // twice -- or, if the input ever described a cycle, never stop at all.
      if (into.has(node.hash) || places.has(node.hash)) continue;

      const span = node.a1 - node.a0;
      const centre = (node.a0 + node.a1) / 2;
      const kids = (children.get(node.hash) ?? []).filter((k) => !into.has(k));
      // The lean: every commit at the same depth is turned by the same amount, so the tree
      // bends as it rises without any two wedges ever changing places.
      const lift = Math.sin(node.depth * BEND_RATE + lean) * BEND;
      // Only a branch tip wanders inside its wedge; a commit with work growing out of it takes
      // the middle, which is what keeps its limb straight.
      const target = kids.length === 0 ? centre + wobble(node.hash) * Math.min(SWAY, span * 0.3) : centre;
      const own = node.from + (target - node.from) * EASE;
      const angle = own + lift;
      const r = node.r;
      maxDepth = Math.max(maxDepth, node.depth);
      into.set(node.hash, {
        x: Math.cos(angle) * r,
        y: Math.sin(angle) * r,
        weight: weight.get(node.hash) ?? 1,
        tips: tips.get(node.hash) ?? 1,
        limb: node.limb,
        tip: kids.length === 0,
        depth: node.depth,
        angle,
        parent: node.parent,
      });
      if (kids.length === 0) continue;

      // Most work first: that one carries the limb on, and keeps the middle.
      const sorted = [...kids].sort((a, b) => {
        const d = (weight.get(b) ?? 1) - (weight.get(a) ?? 1);
        return d !== 0 ? d : (tips.get(b) ?? 1) - (tips.get(a) ?? 1);
      });
      const heaviest = sorted[0]!;
      // Room is shared out by branch tips, because tips are what need room: a hundred commits
      // in a straight line need no more of the fan than one does.
      const total = sorted.reduce((t, k) => t + (tips.get(k) ?? 1), 0);
      const shareOf = (k: string) => ((tips.get(k) ?? 1) / total) * span;

      const give = (k: string, a0: number, a1: number) => {
        const limb = k === heaviest ? node.limb : nextLimb++;
        limbs.push({ from: node.hash, to: k, limb, weight: weight.get(k) ?? 1 });
        stack.push({
          hash: k,
          a0,
          a1,
          depth: node.depth + 1,
          limb,
          parent: node.hash,
          from: own,
          r: childR,
        });
      };

      // Something happened here if a branch leaves, a branch came back, or it has a name on
      // it; those are the commits worth giving room to.
      // A branch is where the interesting part of a history is, and there are never many
      // commits on one, so every commit off the trunk gets the full step. That is what keeps a
      // branch a diagonal limb rather than a horizontal spar with a kink on the end.
      const event =
        kids.length > 1 || (merges.get(node.hash) ?? false) || node.depth === 0 || node.limb !== 0;
      const childR = r + stepLength(event, scale);
      // Side branches are taken off the edges; whatever is left in the middle is the trunk's,
      // so the work that carries on always has the most room for its own branching later.
      const cap = (ARC_LIMIT * scale) / Math.max(childR, 1);
      let left = node.a0;
      let right = node.a1;
      for (const k of sorted.slice(1)) {
        const want = Math.min(shareOf(k), cap);
        // The roomier side; and where there is nothing in it, a side of its own choosing, so
        // branches don't all pile up on the left of the trunk.
        const roomLeft = left - node.a0 + (centre - left);
        const roomRight = node.a1 - right + (right - centre);
        const goLeft =
          Math.abs(roomLeft - roomRight) > 1e-9 ? roomLeft > roomRight : wobble(k) < 0;
        // The trunk is never squeezed below this: it has the rest of the history to carry.
        const keep = cap / 2;
        if (goLeft) {
          const got = Math.max(0, Math.min(want, centre - keep - left));
          give(k, left, left + got);
          left += got;
        } else {
          const got = Math.max(0, Math.min(want, right - centre - keep));
          give(k, right - got, right);
          right -= got;
        }
      }
      // The trunk keeps the middle, at the same angle as the commit it grew from, so a run of
      // work is a straight limb rather than a staircase.
      const half = Math.max(0, Math.min(centre - left, right - centre));
      give(heaviest, centre - half, centre + half);
    }
  };

  // Each unrelated history is grown on its own, then stood beside the ones before it with a gap.
  // Measuring first is the only way to be sure: a fixed spacing is either wasteful for a small
  // history or too narrow for a bushy one, and too narrow means two trees growing through each
  // other, which is exactly the tangle the wedges exist to prevent.
  let groveEdge = 0;

  for (const root of roots) {
    const grove = new Map<string, TreePlace>();
    grow(root, grove);

    let lo = 0;
    let hi = 0;
    for (const p of grove.values()) {
      lo = Math.min(lo, p.x);
      hi = Math.max(hi, p.x);
    }
    const shift = groveEdge - lo;
    for (const [hash, p] of grove) places.set(hash, { ...p, x: p.x + shift });
    groveEdge = hi + shift + GROVE_GAP * scale;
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
    maxDepth,
    scale,
  };
}

/**
 * The commits from `hash` back to its root, along first parents.
 *
 * Clicking a commit lights this up: the path the work took to get there, which is the one thing
 * a picture of a tree can say that a list cannot.
 */
export function ancestryOf(layout: TreeLayout, hash: string | null): Set<string> {
  const out = new Set<string>();
  let cur = hash;
  while (cur && !out.has(cur)) {
    out.add(cur);
    cur = layout.places.get(cur)?.parent ?? null;
  }
  return out;
}

/**
 * The commits along each limb, in the order they grew, starting at the commit the limb left.
 *
 * Drawn segment by segment a limb is a chain of little curves with a kink at every commit; as
 * one path it is a limb. The first point is the parent on the limb below, so a branch grows out
 * of the wood it came from rather than floating beside it.
 */
export function limbChains(layout: TreeLayout): { limb: number; hashes: string[] }[] {
  const byLimb = new Map<number, { from: string; to: string; depth: number }[]>();
  for (const l of layout.limbs) {
    const depth = layout.places.get(l.to)?.depth ?? 0;
    const list = byLimb.get(l.limb);
    if (list) list.push({ ...l, depth });
    else byLimb.set(l.limb, [{ ...l, depth }]);
  }
  const out: { limb: number; hashes: string[] }[] = [];
  for (const [limb, segs] of byLimb) {
    segs.sort((a, b) => a.depth - b.depth);
    const hashes = [segs[0]!.from, ...segs.map((x) => x.to)];
    out.push({ limb, hashes });
  }
  // Thickest first, so a twig is drawn over the limb it leaves rather than under it.
  out.sort((a, b) => (layout.places.get(b.hashes[0]!)?.weight ?? 0) - (layout.places.get(a.hashes[0]!)?.weight ?? 0));
  return out;
}

/** One point along a limb: where it is, and how wide the wood is there. */
export interface WoodPoint {
  x: number;
  y: number;
  w: number;
}

function catmull(a: number, b: number, c: number, d: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
}

/**
 * A limb as a filled shape that tapers from the wood it left to the twig it ends in.
 *
 * Stroked lines are what made the first drawings look like wire: a limb of one width from root
 * to tip is a pipe, and a tree is not made of pipes. This walks the limb as a smooth curve
 * through its commits, works out the half-width at each step, and returns the outline -- up one
 * side and back down the other -- so the wood thins as it goes the way wood does.
 */
export function woodOutline(points: WoodPoint[], steps = 10): string {
  if (points.length < 2) return "";
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))]!;
  const left: string[] = [];
  const right: string[] = [];

  const emit = (x: number, y: number, dx: number, dy: number, w: number) => {
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * (w / 2);
    const ny = (dx / len) * (w / 2);
    left.push(`${(x + nx).toFixed(2)} ${(y + ny).toFixed(2)}`);
    right.push(`${(x - nx).toFixed(2)} ${(y - ny).toFixed(2)}`);
  };

  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const last = i === points.length - 2;
    for (let s = 0; s < steps + (last ? 1 : 0); s += 1) {
      const t = s / steps;
      const x = catmull(p0.x, p1.x, p2.x, p3.x, t);
      const y = catmull(p0.y, p1.y, p2.y, p3.y, t);
      const e = 0.01;
      const dx = catmull(p0.x, p1.x, p2.x, p3.x, t + e) - x;
      const dy = catmull(p0.y, p1.y, p2.y, p3.y, t + e) - y;
      emit(x, y, dx, dy, p1.w + (p2.w - p1.w) * t);
    }
  }
  return `M${left.join("L")}L${right.reverse().join("L")}Z`;
}

/** The same curve as a line, for the thin tendril that marks a merge. */
export function curveThrough(points: { x: number; y: number }[]): string {
  if (points.length < 2) return "";
  const at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))]!;
  let d = `M${at(0).x} ${at(0).y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    d += `C${(p1.x + (p2.x - p0.x) / 6).toFixed(2)} ${(p1.y + (p2.y - p0.y) / 6).toFixed(2)},${(p2.x - (p3.x - p1.x) / 6).toFixed(2)} ${(p2.y - (p3.y - p1.y) / 6).toFixed(2)},${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}
