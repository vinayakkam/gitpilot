import { ancestryOf, layoutTree, limbChains, stepLength, woodOutline, type TreeInput, type TreeLayout } from "./tree";

/** Newest first, the way git log gives it. */
const chain = (n: number): TreeInput[] =>
  Array.from({ length: n }, (_, i) => ({ hash: `c${n - 1 - i}`, parents: i === n - 1 ? [] : [`c${n - 2 - i}`] }));

describe("layoutTree", () => {
  it("grows upwards from the root", () => {
    const t = layoutTree(chain(5));
    const root = t.places.get("c0")!;
    const tip = t.places.get("c4")!;

    expect(root).toBeDefined();
    // Screen coordinates: up the tree is a smaller y, and the root is the lowest thing there is.
    expect(tip.y).toBeLessThan(root.y);
    expect(root.tip).toBe(false);
    expect(tip.tip).toBe(true);
  });

  it("gives a straight run no fan at all, only a lean", () => {
    const t = layoutTree(chain(20));
    const xs = [...t.places.values()].map((p) => p.x);
    const across = Math.max(...xs) - Math.min(...xs);
    // A trunk with nothing growing off it leans as it rises -- a tree, not a ruler -- but it
    // is still one limb going one way, not a fan.
    expect(across).toBeGreaterThan(0);
    expect(across).toBeLessThan(t.height * 0.3);
    expect(t.limbCount).toBe(1);
  });

  it("sends a branch off at an angle and keeps the heavy side as the trunk", () => {
    // c0 is the root; the trunk carries c1..c4, and a two-commit branch leaves c1.
    const commits: TreeInput[] = [
      { hash: "c4", parents: ["c3"] },
      { hash: "b2", parents: ["b1"] },
      { hash: "b1", parents: ["c1"] },
      { hash: "c3", parents: ["c2"] },
      { hash: "c2", parents: ["c1"] },
      { hash: "c1", parents: ["c0"] },
      { hash: "c0", parents: [] },
    ];
    const t = layoutTree(commits);

    // The trunk is one limb all the way; the branch is a second one.
    expect(t.places.get("c0")!.limb).toBe(t.places.get("c4")!.limb);
    expect(t.places.get("b1")!.limb).not.toBe(t.places.get("c4")!.limb);
    expect(t.limbCount).toBe(2);
    // The branch really leaves: its tip is well off the trunk's line.
    const away = Math.abs(t.places.get("b2")!.x - t.places.get("c4")!.x);
    expect(away).toBeGreaterThan(20);
    // Weight: the root carries everything, a tip carries only itself.
    expect(t.places.get("c0")!.weight).toBe(7);
    expect(t.places.get("b2")!.weight).toBe(1);
  });

  it("draws a merge as the limb curving back in, not as a second trunk", () => {
    const commits: TreeInput[] = [
      { hash: "m", parents: ["c2", "b1"] },
      { hash: "b1", parents: ["c1"] },
      { hash: "c2", parents: ["c1"] },
      { hash: "c1", parents: [] },
    ];
    const t = layoutTree(commits);

    // The merge is placed by its first parent, so it stays on the trunk.
    expect(t.limbs.some((l) => l.from === "c2" && l.to === "m")).toBe(true);
    expect(t.limbs.some((l) => l.to === "m" && l.from === "b1")).toBe(false);
    // And the branch is shown rejoining.
    expect(t.joins).toEqual([{ from: "b1", to: "m", limb: t.places.get("b1")!.limb }]);
  });

  it("is the same picture every time, for the same repository", () => {
    const a = layoutTree(chain(20));
    const b = layoutTree(chain(20));
    expect([...a.places.entries()]).toEqual([...b.places.entries()]);
  });

  it("stands unrelated histories side by side instead of on top of each other", () => {
    const commits: TreeInput[] = [
      { hash: "a1", parents: ["a0"] },
      { hash: "a0", parents: [] },
      { hash: "z1", parents: ["z0"] },
      { hash: "z0", parents: [] },
    ];
    const t = layoutTree(commits);
    expect(Math.abs(t.places.get("a0")!.x - t.places.get("z0")!.x)).toBeGreaterThan(50);
  });

  it("copes with a parent that hasn't been loaded yet", () => {
    // The oldest page of a long history: its last commit's parent is off the end.
    const t = layoutTree([
      { hash: "c1", parents: ["c0"] },
      { hash: "c0", parents: ["not-loaded"] },
    ]);
    expect(t.places.size).toBe(2);
    expect(t.places.get("c0")!.weight).toBe(2);
  });

  it("has nothing to draw for an empty repository", () => {
    const t = layoutTree([]);
    expect(t.places.size).toBe(0);
    expect(t.limbCount).toBe(0);
  });
});

describe("layoutTree, given input git shouldn't produce", () => {
  it("places a repeated commit once rather than twice", () => {
    const t = layoutTree([
      { hash: "c2", parents: ["c1"] },
      { hash: "c2", parents: ["c1"] },
      { hash: "c1", parents: [] },
    ]);
    expect(t.places.size).toBe(2);
  });

  it("stops even if the input describes a loop", () => {
    // Nothing git produces, but a walk that trusted its input would never finish.
    const t = layoutTree([
      { hash: "a", parents: ["b"] },
      { hash: "b", parents: ["a"] },
    ]);
    expect(t.places.size).toBeLessThanOrEqual(2);
  });
});

/** Do two open line segments cross? (Shared endpoints -- a parent and its child -- don't count.) */
function crosses(
  a: { x: number; y: number },
  b: { x: number; y: number },
  c: { x: number; y: number },
  d: { x: number; y: number },
): boolean {
  const side = (p: { x: number; y: number }, q: { x: number; y: number }, r: { x: number; y: number }) =>
    Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  const same = (p: { x: number; y: number }, q: { x: number; y: number }) =>
    Math.abs(p.x - q.x) < 1e-6 && Math.abs(p.y - q.y) < 1e-6;
  if (same(a, c) || same(a, d) || same(b, c) || same(b, d)) return false;
  const d1 = side(a, b, c);
  const d2 = side(a, b, d);
  const d3 = side(c, d, a);
  const d4 = side(c, d, b);
  return d1 !== d2 && d3 !== d4 && d1 !== 0 && d2 !== 0 && d3 !== 0 && d4 !== 0;
}

function anyCrossing(t: TreeLayout): string | null {
  const seg = t.limbs.map((l) => ({ l, a: t.places.get(l.from)!, b: t.places.get(l.to)! }));
  for (let i = 0; i < seg.length; i += 1) {
    for (let j = i + 1; j < seg.length; j += 1) {
      const p = seg[i]!;
      const q = seg[j]!;
      if (crosses(p.a, p.b, q.a, q.b)) return `${p.l.from}->${p.l.to} crosses ${q.l.from}->${q.l.to}`;
    }
  }
  return null;
}

describe("the tree never tangles", () => {
  /** A deliberately awkward history: branches off branches, of very uneven sizes. */
  function bushy(): TreeInput[] {
    const out: TreeInput[] = [];
    const add = (hash: string, parent: string | null) => out.push({ hash, parents: parent ? [parent] : [] });
    add("r", null);
    let trunk = "r";
    for (let i = 0; i < 24; i += 1) {
      const next = `t${i}`;
      add(next, trunk);
      trunk = next;
      // A branch leaves every third trunk commit, each a different length.
      if (i % 3 === 0) {
        let tip = trunk;
        for (let j = 0; j < (i % 5) + 1; j += 1) {
          const b = `b${i}_${j}`;
          add(b, tip);
          tip = b;
          // And a twig off the branch, so there are branches off branches.
          if (j === 1) add(`w${i}`, tip);
        }
      }
    }
    // git log order: newest first.
    return out.reverse();
  }

  it("keeps every limb clear of every other one, on a history built to tangle", () => {
    const t = layoutTree(bushy());
    expect(t.places.size).toBeGreaterThan(40);
    expect(t.limbCount).toBeGreaterThan(5);
    // Not a matter of tuning: nested wedges plus a radius that grows with depth make it geometry.
    expect(anyCrossing(t)).toBeNull();
  });

  it("keeps them clear in a grove of unrelated histories too", () => {
    const one = bushy();
    const two = bushy().map((c) => ({
      hash: `z${c.hash}`,
      parents: c.parents.map((p) => `z${p}`),
    }));
    const t = layoutTree([...one, ...two]);
    expect(anyCrossing(t)).toBeNull();
  });

  it("gives a wider fan to a history with more branch tips", () => {
    const narrow = layoutTree(chain(10));
    // Three commits per branch, because a limb eases out over its first few: one commit off
    // the root has barely left it yet, by design.
    const wide = layoutTree([
      ...Array.from({ length: 8 }, (_, i) => [
        { hash: `tip${i}c`, parents: [`tip${i}b`] },
        { hash: `tip${i}b`, parents: [`tip${i}`] },
        { hash: `tip${i}`, parents: ["r"] },
      ]).flat(),
      { hash: "r", parents: [] },
    ]);
    expect(narrow.places.get("r0")?.tips ?? 1).toBe(1);
    expect(wide.places.get("r")!.tips).toBe(8);
    expect(wide.width).toBeGreaterThan(narrow.width);
  });
});

describe("growing outwards", () => {
  it("spends its room where something happened", () => {
    // A commit a branch leaves from, or that one was merged back into, gets the full step; a
    // commit in a straight run gets a short one, so a hundred quiet commits don't turn the
    // picture into a flagpole.
    expect(stepLength(true)).toBeGreaterThan(stepLength(false) * 2);
    expect(stepLength(false)).toBeGreaterThan(0);
  });

  it("puts every commit further from the root than the one it grew from", () => {
    const t = layoutTree([
      { hash: "b1", parents: ["c1"] },
      { hash: "c2", parents: ["c1"] },
      { hash: "c1", parents: ["c0"] },
      { hash: "c0", parents: [] },
    ]);
    const from = (h: string) => Math.hypot(t.places.get(h)!.x - t.places.get("c0")!.x, t.places.get(h)!.y - t.places.get("c0")!.y);
    expect(from("c1")).toBeGreaterThan(0);
    expect(from("c2")).toBeGreaterThan(from("c1"));
    expect(from("b1")).toBeGreaterThan(from("c1"));
  });

  it("walks a commit's ancestry back to the root", () => {
    const t = layoutTree([
      { hash: "b2", parents: ["b1"] },
      { hash: "b1", parents: ["c1"] },
      { hash: "c2", parents: ["c1"] },
      { hash: "c1", parents: ["c0"] },
      { hash: "c0", parents: [] },
    ]);
    expect([...ancestryOf(t, "b2")].sort()).toEqual(["b1", "b2", "c0", "c1"]);
    // The other branch is not on the way there.
    expect(ancestryOf(t, "b2").has("c2")).toBe(false);
    expect(ancestryOf(t, null).size).toBe(0);
    expect(ancestryOf(t, "nope").size).toBe(1);
  });

  it("walks each limb from the commit it grew out of to its tip", () => {
    const t = layoutTree([
      { hash: "b2", parents: ["b1"] },
      { hash: "b1", parents: ["c1"] },
      { hash: "c2", parents: ["c1"] },
      { hash: "c1", parents: ["c0"] },
      { hash: "c0", parents: [] },
    ]);
    const chains = limbChains(t);
    expect(chains).toHaveLength(2);
    // The heavier side carries the trunk on: two commits grew along b, only one along c2.
    expect(chains[0]!.hashes).toEqual(["c0", "c1", "b1", "b2"]);
    // A branch starts at the commit it left, so it grows out of that wood, not beside it.
    expect(chains[1]!.hashes).toEqual(["c1", "c2"]);
  });

  it("draws a limb as wood that tapers rather than a line of one width", () => {
    const d = woodOutline([
      { x: 0, y: 100, w: 12 },
      { x: 0, y: 60, w: 8 },
      { x: 0, y: 20, w: 3 },
    ]);
    // A closed outline: up one side of the limb and back down the other.
    expect(d.startsWith("M")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
    const xs = [...d.matchAll(/(-?\d+\.\d+) (-?\d+\.\d+)/g)].map((m) => Number(m[1]));
    // Wide at the bottom, narrow at the top: the widest pair is further apart than the last.
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(10);
    expect(woodOutline([{ x: 0, y: 0, w: 4 }])).toBe("");
  });
});
