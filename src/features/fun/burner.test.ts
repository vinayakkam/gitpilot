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
  expect(ago(5 * 3_600_000)).toBe("5 h ago");
  expect(ago(72 * 3_600_000)).toBe("3 days ago");
});

import { type BurnEvent, burnRate, burnSeries, compact, flameLevel, tallyByAgent } from "./burner";

const ev = (at: number, agent: string, tokens: number, adds = 1, dels = 0): BurnEvent => ({ at, path: "a.ts", agent, adds, dels, tokens });

test("the rate counts only the last minute", () => {
  const now = 1_000_000;
  expect(burnRate([ev(now - 1000, "A", 50), ev(now - 59_000, "A", 25), ev(now - 61_000, "A", 999)], now)).toBe(75);
  expect(burnRate([], now)).toBe(0);
});

test("the sparkline buckets tokens oldest first, and a future event lands in the newest bucket", () => {
  const now = 100_000;
  const s = burnSeries([ev(now - 1000, "A", 5), ev(now - 15_000, "A", 7), ev(now + 3000, "A", 2), ev(now - 999_999, "A", 100)], now, 3, 10_000);
  expect(s).toEqual([0, 7, 7]);
});

test("each writer's tokens and lines add up, biggest first", () => {
  expect(tallyByAgent([ev(1, "You", 10, 2, 1), ev(2, "Claude Code", 40, 5), ev(3, "You", 5, 1)])).toEqual([
    { agent: "Claude Code", tokens: 40, lines: 5 },
    { agent: "You", tokens: 15, lines: 4 },
  ]);
});

test("the flame grows with the rate, and numbers read short", () => {
  expect([0, 50, 800, 5000].map(flameLevel)).toEqual([0, 1, 2, 3]);
  expect([950, 1200, 1000, 34_400, 1_500_000].map(compact)).toEqual(["950", "1.2k", "1k", "34k", "1.5M"]);
  expect([999_499, 999_600].map(compact)).toEqual(["999k", "1M"]);
});
