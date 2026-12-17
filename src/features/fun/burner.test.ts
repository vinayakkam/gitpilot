import type { FileDiff } from "@/bindings/FileDiff";
import { ago, burnFile, fingerprint, freshLines, linesOf } from "./burner";

const diff = (lines: [string, string][], additions = 0, deletions = 0): FileDiff =>
  ({
    oldPath: "a.ts",
    newPath: "a.ts",
    binary: false,
    newFile: false,
    deletedFile: false,
    renamed: false,
    similarity: null,
    oldMode: null,
    newMode: null,
    additions,
    deletions,
    truncated: false,
    conflictView: false,
    hunkActions: true,
    image: null,
    hunks: [
      {
        header: "@@ -1 +1 @@",
        oldStart: 1,
        oldLines: 1,
        newStart: 1,
        newLines: 1,
        section: "",
        lines: lines.map(([kind, content], i) => ({ kind: kind as "add", content, oldNo: i + 1, newNo: i + 1, crlf: false })),
      },
    ],
  }) as FileDiff;

test("a diff becomes added, removed and context lines, capped", () => {
  const d = diff([["context", "a"], ["del", "b"], ["add", "c"], ["noNewline", "x"]], 1, 1);
  expect(linesOf(d).map((l) => l.kind)).toEqual(["ctx", "del", "add"]);
  expect(linesOf(d, 2)).toHaveLength(2);
  expect(burnFile("a.ts", d)).toMatchObject({ path: "a.ts", adds: 1, dels: 1 });
});

test("only the lines that just appeared count as fresh", () => {
  const before = linesOf(diff([["add", "one"], ["add", "two"], ["context", "same"]]));
  const after = linesOf(diff([["add", "one"], ["add", "two"], ["add", "two"], ["add", "three"], ["context", "same"]]));
  expect([...freshLines(before, after)]).toEqual([2, 3]);
  // Everything is fresh the first time a file is seen.
  expect([...freshLines(undefined, before)]).toEqual([0, 1]);
});

test("a file that changes gets a different fingerprint", () => {
  const a = burnFile("a.ts", diff([["add", "x"]], 1));
  const b = burnFile("a.ts", diff([["add", "y"]], 1));
  expect(fingerprint(a)).not.toBe(fingerprint(b));
  expect(fingerprint(a)).toBe(fingerprint(burnFile("a.ts", diff([["add", "x"]], 1))));
});

test("times read as words", () => {
  expect(ago(500)).toBe("just now");
  expect(ago(12_000)).toBe("12 s ago");
  expect(ago(180_000)).toBe("3 min ago");
});
