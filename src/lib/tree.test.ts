import { layoutTree, type TreeInput } from "./tree";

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

  it("gives a straight run no fan at all", () => {
    const t = layoutTree(chain(6));
    const xs = [...t.places.values()].map((p) => p.x);
    // A trunk with nothing growing off it wanders a little and no more.
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(12);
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
