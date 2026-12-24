import { act, renderHook, waitFor } from "@testing-library/react";
import { status } from "@/test/fixtures";
import { useLiveWatch } from "./useLiveWatch";

const api = vi.hoisted(() => ({ status: vi.fn(), diffFile: vi.fn(), agentsRunning: vi.fn(), agentWriters: vi.fn() }));
vi.mock("@/lib/api", () => ({ api }));

const file = (path: string) => ({ path, origPath: null, area: "unstaged" as const, change: "modified" as const, conflict: null, submodule: false, ignored: false });
const diff = (...lines: string[]) => ({ binary: false, additions: lines.length, deletions: 0, hunks: [{ lines: lines.map((content, i) => ({ kind: "add", content, newNo: i + 1, oldNo: null })) }] });

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.agentsRunning.mockResolvedValue([]);
  api.agentWriters.mockResolvedValue([]);
});

test("a look still under way when the repository changes leaves nothing behind", async () => {
  let old!: (s: unknown) => void;
  api.status.mockImplementation((id: number) => (id === 1 ? new Promise((r) => (old = r)) : Promise.resolve(status([file("new.txt")]))));
  api.diffFile.mockImplementation(async (_: number, path: string) => diff(`a line of ${path}`));
  const { result, rerender } = renderHook(({ id, rev }) => useLiveWatch(id, true, rev), { initialProps: { id: 1, rev: 0 } });
  await waitFor(() => expect(api.status).toHaveBeenCalledWith(1));

  rerender({ id: 2, rev: 0 });
  await act(async () => old(status([file("old.txt")])));
  rerender({ id: 2, rev: 1 });
  await waitFor(() => expect(result.current.files.map((f) => f.path)).toEqual(["new.txt"]));
  // The new repository's first look is its baseline, not something somebody just wrote.
  expect(result.current.tokens).toBe(0);
  expect(result.current.events).toEqual([]);
});

test("the same change made again after being undone counts again", async () => {
  api.status.mockResolvedValue(status([]));
  api.diffFile.mockResolvedValue(diff("some words here"));
  const { result, rerender } = renderHook(({ rev }) => useLiveWatch(1, true, rev), { initialProps: { rev: 0 } });
  let rev = 0;
  const look = async (files: ReturnType<typeof file>[]) => {
    const calls = api.status.mock.calls.length;
    api.status.mockResolvedValue(status(files));
    rerender({ rev: ++rev });
    await waitFor(() => expect(api.status.mock.calls.length).toBeGreaterThan(calls));
    await act(() => new Promise((r) => setTimeout(r, 20)));
  };
  await act(() => new Promise((r) => setTimeout(r, 20)));
  await look([file("a.txt")]);
  expect(result.current.events).toHaveLength(1);
  await look([]);
  await look([file("a.txt")]);
  expect(result.current.events).toHaveLength(2);
});
