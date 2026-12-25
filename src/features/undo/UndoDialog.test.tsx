import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { UndoPoint } from "@/bindings/UndoPoint";
import { Toaster } from "@/components/layout/Toaster";
import { useIntegrate } from "@/lib/useIntegrate";
import { AppStoreProvider } from "@/store/AppStore";
import { expectNoAxeViolations } from "@/test/axe";
import { repo, settings, status } from "@/test/fixtures";
import { UndoDialog, whatComesBack } from "./UndoDialog";
import { askUndo } from "./undoStore";

const api = vi.hoisted(() => ({
  settingsGet: vi.fn(),
  repoList: vi.fn(),
  appInfo: vi.fn(),
  repoOpen: vi.fn(),
  status: vi.fn(),
  undoOperation: vi.fn(),
  branchMerge: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api, onProgress: () => Promise.resolve(() => {}) }));

const point: UndoPoint = {
  op: "merge",
  backup: "refs/gitpilot/backups/1700000000000",
  what: "the merge of feature",
  branch: "main",
  before: "1111111aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  after: "2222222bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  commits: 2,
  mode: "keep",
};

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.settingsGet.mockResolvedValue({ ...settings, successNotifications: false });
  api.repoList.mockResolvedValue([repo]);
  api.appInfo.mockResolvedValue({ version: "0.8.9", os: "linux", gitPath: "git", gitVersion: "2.56.1", gitError: null, globalIdentity: null, dataDir: "/d" });
  api.repoOpen.mockResolvedValue(repo);
  api.status.mockResolvedValue({ ...status([]), branch: { ...status([]).branch, upstream: null } });
  api.undoOperation.mockResolvedValue({ name: "refs/gitpilot/backups/1700000000500", hash: point.after, subject: "", time: 0, label: "before undo on main", wip: null });
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  askUndo(null);
});

function MergeButton() {
  const integrate = useIntegrate();
  return <button onClick={() => void integrate("Merge", () => api.branchMerge(1, "feature"), "Merged feature into main")}>merge</button>;
}

const setup = () =>
  render(
    <AppStoreProvider>
      <MergeButton />
      <Toaster />
      <UndoDialog />
    </AppStoreProvider>,
  );

test("a finished merge offers Undo even with success messages off, and Undo asks before it does anything", async () => {
  api.branchMerge.mockResolvedValue(point);
  setup();
  await waitFor(() => expect(api.repoOpen).toHaveBeenCalled());
  fireEvent.click(screen.getByText("merge"));
  fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
  expect(await screen.findByText("Undo the merge of feature?")).toBeTruthy();
  expect(screen.getByText(/goes back to/).textContent).toMatch(/1111111/);
  expect(screen.getByText(/The 2 commits the merge brought in leave main/)).toBeTruthy();
  expect(api.undoOperation).not.toHaveBeenCalled();

  fireEvent.click(screen.getAllByRole("button", { name: "Undo" }).at(-1)!);
  await waitFor(() => expect(api.undoOperation).toHaveBeenCalledWith(1, point));
  expect(await screen.findByText("Undid the merge of feature")).toBeTruthy();
});

test("a merge that changed nothing offers nothing to undo", async () => {
  api.branchMerge.mockResolvedValue(null);
  setup();
  await waitFor(() => expect(api.repoOpen).toHaveBeenCalled());
  fireEvent.click(screen.getByText("merge"));
  await waitFor(() => expect(api.branchMerge).toHaveBeenCalled());
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
});

test("a branch that matches its remote warns that the merge may already be pushed", async () => {
  api.status.mockResolvedValue(status([]));
  setup();
  await waitFor(() => expect(api.status).toHaveBeenCalled());
  act(() => askUndo({ repoId: 1, point }));
  expect(await screen.findByText(/may already be pushed/)).toBeTruthy();
});

test("a refused undo keeps the dialog open with nothing changed", async () => {
  api.undoOperation.mockRejectedValue({ kind: "invalidInput", message: "The branch has moved since then.", detail: null });
  setup();
  await waitFor(() => expect(api.repoOpen).toHaveBeenCalled());
  act(() => askUndo({ repoId: 1, point }));
  fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
  expect(await screen.findByText(/moved since then/)).toBeTruthy();
  expect(screen.getByText("Undo the merge of feature?")).toBeTruthy();
});

test("each operation says what comes back", () => {
  expect(whatComesBack({ ...point, op: "pull" })).toMatch(/still on the remote/);
  expect(whatComesBack({ ...point, op: "rebase" })).toMatch(/as they were before/);
  expect(whatComesBack({ ...point, op: "cherryPick" })).toMatch(/original is untouched/);
  expect(whatComesBack({ ...point, op: "reset", mode: "keep" })).toMatch(/uncommitted work it discarded/);
  expect(whatComesBack({ ...point, op: "reset", mode: "mixed" })).toMatch(/files aren't touched/);
});

test("no accessibility violations", async () => {
  const { container } = setup();
  await waitFor(() => expect(api.repoOpen).toHaveBeenCalled());
  act(() => askUndo({ repoId: 1, point }));
  await screen.findByText("Undo the merge of feature?");
  await expectNoAxeViolations(container);
});
