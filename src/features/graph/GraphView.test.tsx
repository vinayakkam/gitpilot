import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CommitSummary } from "@/bindings/CommitSummary";
import { AppStoreProvider } from "@/store/AppStore";
import { expectNoAxeViolations } from "@/test/axe";
import { repo, settings, status } from "@/test/fixtures";
import { GraphView } from "./GraphView";

const api = vi.hoisted(() => ({
  settingsGet: vi.fn(),
  repoList: vi.fn(),
  appInfo: vi.fn(),
  repoOpen: vi.fn(),
  status: vi.fn(),
  log: vi.fn(),
  commitGet: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api, onProgress: () => Promise.resolve(() => {}) }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn(() => Promise.resolve()) }));

const commit = (hash: string, parents: string[], subject: string, refs: string[] = []): CommitSummary => ({
  hash: hash.repeat(40).slice(0, 40),
  shortHash: hash.repeat(7).slice(0, 7),
  parents: parents.map((p) => p.repeat(40).slice(0, 40)),
  authorName: "Ada",
  authorEmail: "ada@example.com",
  authorTime: 1_763_200_000,
  committerName: "Ada",
  committerEmail: "ada@example.com",
  commitTime: 1_763_200_000,
  refs,
  subject,
});

// A merge, its two sides, and the commit they both came from.
const commits = [
  commit("m", ["a", "b"], "Merge the side branch", ["HEAD -> main"]),
  commit("a", ["r"], "Work on main"),
  commit("b", ["r"], "Work on the side branch", ["side"]),
  commit("r", [], "First commit"),
];

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.settingsGet.mockResolvedValue(settings);
  api.repoList.mockResolvedValue([repo]);
  api.appInfo.mockResolvedValue({ version: "0.8.0", os: "linux", gitPath: "git", gitVersion: "2.43.0", gitError: null, globalIdentity: null, dataDir: "/d" });
  api.repoOpen.mockResolvedValue(repo);
  api.status.mockResolvedValue(status([]));
  api.log.mockResolvedValue({ commits, hasMore: false });
  api.commitGet.mockResolvedValue({
    summary: commits[0],
    message: "Merge the side branch\n\nBecause both halves were finished.",
    files: [{ path: "src/main.rs", change: "modified", origPath: null, added: 2, removed: 1, binary: false }],
    comparedToFirstParent: true,
  });
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});

const inStore = (ui: React.ReactNode) => render(<AppStoreProvider>{ui}</AppStoreProvider>);

describe("GraphView", () => {
  it("draws a dot per commit and says how wide the history is", async () => {
    const { container } = inStore(<GraphView />);

    expect(await screen.findByText(/4 commits/)).toBeInTheDocument();
    // Two lanes, because the side branch runs beside main until the merge.
    expect(screen.getByText(/2 lanes/)).toBeInTheDocument();
    await waitFor(() => expect(container.querySelectorAll("circle").length).toBeGreaterThanOrEqual(4));
    expect(screen.getByText("First commit")).toBeInTheDocument();
    expect(screen.getByText(/HEAD -> main/)).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it("shows what a commit did when its row is clicked", async () => {
    inStore(<GraphView />);
    fireEvent.click(await screen.findByText("Merge the side branch"));

    await waitFor(() => expect(api.commitGet).toHaveBeenCalledWith(1, commits[0]!.hash));
    expect(await screen.findByText("Merge")).toBeInTheDocument();
    expect(screen.getByText("src/main.rs")).toBeInTheDocument();
    expect(screen.getByText(/against the first parent/)).toBeInTheDocument();
  });

  it("zooms out and back again", async () => {
    inStore(<GraphView />);
    await screen.findByText(/4 commits/);
    expect(screen.getByText("100%")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.getByText("80%")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset zoom" }));
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("says so when there is nothing to draw", async () => {
    api.log.mockResolvedValue({ commits: [], hasMore: false });
    inStore(<GraphView />);

    expect(await screen.findByText("Nothing to draw yet")).toBeInTheDocument();
  });
});
