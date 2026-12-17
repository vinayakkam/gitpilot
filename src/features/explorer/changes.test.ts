import type { FileEntry } from "@/bindings/FileEntry";
import { changedTree, changeIndex } from "./changes";

const f = (path: string, change: FileEntry["change"], area: FileEntry["area"] = "unstaged"): FileEntry => ({
  path,
  origPath: null,
  area,
  change,
  conflict: null,
  submodule: false,
  ignored: false,
});

test("folders count every changed file under them, at any depth", () => {
  const idx = changeIndex([f("a/b/c.ts", "modified"), f("a/d.ts", "untracked", "untracked"), f("top.md", "modified")]);
  expect(idx.inFolder.get("a")).toBe(2);
  expect(idx.inFolder.get("a/b")).toBe(1);
  expect(idx.inFolder.has("")).toBe(false);
});

test("a file staged and changed again shows its stronger change once", () => {
  const idx = changeIndex([f("x.ts", "modified", "staged"), f("x.ts", "deleted")]);
  expect(idx.byPath.get("x.ts")).toBe("deleted");
  expect(idx.byPath.size).toBe(1);
});

test("the changed tree has folders first, then files, each sorted", () => {
  const tree = changedTree(changeIndex([f("src/z.ts", "modified"), f("src/lib/a.ts", "added", "staged"), f("src/b.ts", "untracked", "untracked")]));
  expect(tree[""]!.map((e) => e.name)).toEqual(["src"]);
  expect(tree["src"]!.map((e) => e.name)).toEqual(["lib", "b.ts", "z.ts"]);
  expect(tree["src"]!.find((e) => e.name === "b.ts")!.tracked).toBe(false);
});
