import { render, screen } from "@testing-library/react";
import type { IntegratePreview } from "@/bindings/IntegratePreview";
import { expectNoAxeViolations } from "@/test/axe";
import { IntegratePreviewPanel } from "./IntegratePreviewPanel";
import { previewBlocks } from "./integratePreview";

const commit = (n: number) => ({ hash: `h${n}`.padEnd(40, "0"), shortHash: `h${n}`, subject: `Change ${n}`, author: "Ada", time: 1_700_000_000 });

const base: IntegratePreview = {
  kind: "merge",
  current: "main",
  other: "feature",
  commits: [commit(2), commit(1)],
  total: 2,
  otherSide: 1,
  upToDate: false,
  fastForward: false,
  ffOnlyRefused: false,
  unrelated: false,
  files: 3,
  conflicts: [],
  blockedBy: [],
};

const show = (p: IntegratePreview | null, loading = false) =>
  render(<IntegratePreviewPanel preview={p} loading={loading} error={null} kind={p?.kind ?? "merge"} other="feature" />);

test("a merge says what comes in, that a merge commit is made, and that nothing should conflict", () => {
  show(base);
  expect(screen.getByText(/2 commits come in from/)).toBeTruthy();
  expect(screen.getByText(/makes a merge commit/)).toBeTruthy();
  expect(screen.getByText("Change 2")).toBeTruthy();
  expect(screen.getByText("3 files change.")).toBeTruthy();
  expect(screen.getByText("No conflicts expected.")).toBeTruthy();
  expect(previewBlocks(base)).toBe(false);
});

test("a fast-forward says no merge commit is made, and doesn't talk about conflicts", () => {
  show({ ...base, fastForward: true, otherSide: 0, total: 1, commits: [commit(1)] });
  expect(screen.getByText(/A fast-forward/)).toBeTruthy();
  expect(screen.getByText(/picking up 1 commit/)).toBeTruthy();
  expect(screen.queryByText(/conflict/i)).toBeNull();
});

test("files changed on both sides are named; for a rebase they only may conflict", () => {
  const { unmount } = show({ ...base, conflicts: ["src/app.ts", "README.md"] });
  expect(screen.getByText(/2 files changed on both sides and will likely conflict/)).toBeTruthy();
  expect(screen.getByText("src/app.ts")).toBeTruthy();
  unmount();
  render(<IntegratePreviewPanel preview={{ ...base, kind: "rebase", conflicts: ["src/app.ts"] }} loading={false} error={null} kind="rebase" other="feature" />);
  expect(screen.getByText(/1 file changed on both sides and may conflict/)).toBeTruthy();
  expect(screen.getByText(/Replayed from main/)).toBeTruthy();
});

test("uncommitted changes Git would refuse to work over stop it before it starts", () => {
  const p = { ...base, blockedBy: ["src/app.ts"] };
  show(p);
  expect(screen.getByText(/Git won't start/)).toBeTruthy();
  expect(screen.getByText("src/app.ts")).toBeTruthy();
  expect(previewBlocks(p)).toBe(true);
});

test("nothing to do, and no shared history, both keep the button off", () => {
  const done = { ...base, upToDate: true, total: 0, commits: [] };
  const { unmount } = show(done);
  expect(screen.getByText(/Nothing to do/)).toBeTruthy();
  expect(previewBlocks(done)).toBe(true);
  unmount();
  const apart = { ...base, unrelated: true };
  show(apart);
  expect(screen.getByText(/share no history/)).toBeTruthy();
  expect(previewBlocks(apart)).toBe(true);
});

test("an old Git that can't predict conflicts says so instead of promising none", () => {
  show({ ...base, conflicts: null });
  expect(screen.getByText(/needs Git 2.38 or newer/)).toBeTruthy();
  expect(screen.queryByText("No conflicts expected.")).toBeNull();
});

test("a preview for another branch is never shown as this one's", () => {
  render(<IntegratePreviewPanel preview={{ ...base, other: "older" }} loading error={null} kind="merge" other="feature" />);
  expect(screen.getByText(/Looking at what will change/)).toBeTruthy();
  expect(screen.queryByText("Change 2")).toBeNull();
});

test("many commits are listed in part, and counted", () => {
  const commits = Array.from({ length: 12 }, (_, i) => commit(i));
  show({ ...base, commits, total: 60 });
  expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(8);
  expect(screen.getByText("and 52 more commits.")).toBeTruthy();
});

test("no accessibility violations", async () => {
  const { container } = show({ ...base, conflicts: ["a.txt"], blockedBy: ["b.txt"] });
  await expectNoAxeViolations(container);
});

test("a merge Git is set to refuse (fast-forward only) says so and keeps the button off", () => {
  const p = { ...base, ffOnlyRefused: true };
  show(p);
  expect(screen.getByText(/allow only fast-forward merges/)).toBeTruthy();
  expect(screen.queryByText("No conflicts expected.")).toBeNull();
  expect(previewBlocks(p)).toBe(true);
});

test("a merge that could fast-forward but is set to always make a merge commit says so", () => {
  show({ ...base, otherSide: 0 });
  expect(screen.getByText(/could just move ahead/)).toBeTruthy();
  expect(screen.queryByText(/0 commits of its own/)).toBeNull();
});
