import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expectNoAxeViolations } from "@/test/axe";
import { burnTokens, TokenBurner } from "./TokenBurner";

const api = vi.hoisted(() => ({
  log: vi.fn(),
  commitGet: vi.fn(),
  commitDiffFile: vi.fn(),
  status: vi.fn(),
  diffFile: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api }));
const store = vi.hoisted(() => ({ activeRepo: { id: 1 }, settings: { tokenBurner: true }, revision: 0 }));
vi.mock("@/store/AppStore", () => ({ useStore: () => store }));

const fileDiff = (adds: string[]) => ({
  oldPath: "x",
  newPath: "x",
  binary: false,
  newFile: false,
  deletedFile: false,
  renamed: false,
  similarity: null,
  oldMode: null,
  newMode: null,
  additions: adds.length,
  deletions: 0,
  truncated: false,
  conflictView: false,
  hunkActions: true,
  image: null,
  hunks: [{ header: "@@", oldStart: 1, oldLines: 0, newStart: 1, newLines: adds.length, section: "", lines: adds.map((content, i) => ({ kind: "add", content, oldNo: null, newNo: i + 1, crlf: false })) }],
});

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
  for (const f of Object.values(api)) f.mockReset();
  api.log.mockResolvedValue({ commits: [{ hash: "abc", subject: "Add things" }] });
  api.commitGet.mockResolvedValue({
    files: [
      { path: "src/one.ts", origPath: null, binary: false },
      { path: "docs/two.md", origPath: null, binary: false },
      { path: "logo.png", origPath: null, binary: true },
    ],
  });
  api.commitDiffFile.mockImplementation(async (_id: number, _h: string, path: string) => fileDiff([`// ${path}`, "const x = 1;"]));
});

test("the replay lists each file the commit touched and writes them one after another", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  render(<TokenBurner />);
  act(() => burnTokens());
  const files = await screen.findByRole("list", { name: "Files" });
  await within(files).findByText("one.ts");
  expect(within(files).getByText("two.md")).toBeTruthy();
  // Binary files are left out.
  expect(within(files).queryByText("logo.png")).toBeNull();
  expect(within(files).getByText(/: being written/)).toBeTruthy();
  expect(within(files).getByText(/: waiting/)).toBeTruthy();
  // Each tick renders before the next is scheduled, so time is moved on a little at a time.
  for (let i = 0; i < 400; i++) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
  }
  expect(within(files).getAllByText(/: done/)).toHaveLength(2);
  expect(screen.getByText(/2 of 2 files written/)).toBeTruthy();
  vi.useRealTimers();
});

test("watch live marks a file as being edited when its changes move", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  api.status.mockResolvedValue({ files: [{ path: "src/app.ts", origPath: null, area: "unstaged", change: "modified", submodule: false }] });
  api.diffFile.mockResolvedValue(fileDiff(["first"]));
  render(<TokenBurner />);
  act(() => burnTokens());
  fireEvent.click(await screen.findByRole("radio", { name: "Watch live" }));
  const files = await screen.findByRole("list", { name: "Files" });
  await within(files).findByText("app.ts");
  // What was already there when watching began is the baseline, not news.
  expect(within(files).queryByText(/being edited now/)).toBeNull();
  api.diffFile.mockResolvedValue(fileDiff(["first", "second line the agent wrote"]));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2100);
  });
  expect(within(files).getByText(/: being edited now/)).toBeTruthy();
  expect(screen.getByText("second line the agent wrote")).toBeTruthy();
  expect(screen.getByText(/1 being edited now/)).toBeTruthy();
  vi.useRealTimers();
});

test("no accessibility violations", async () => {
  const { baseElement } = render(<TokenBurner />);
  act(() => burnTokens());
  await screen.findByText("one.ts");
  await expectNoAxeViolations(baseElement);
});
