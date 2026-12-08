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
  it("draws the repository as a tree, not a list of rows", async () => {
    const { container } = inStore(<GraphView />);

    expect(await screen.findByText(/4 commits/)).toBeInTheDocument();
    // Two limbs: the trunk, and the side branch that leaves it and is merged back.
    expect(screen.getByText(/2 branches/)).toBeInTheDocument();
    expect(screen.getByText(/the first commit is the root/)).toBeInTheDocument();
    // A dot and a hit target per commit, and a line per parent link.
    await waitFor(() => expect(container.querySelectorAll("circle").length).toBeGreaterThanOrEqual(8));
    expect(container.querySelectorAll("path").length).toBeGreaterThanOrEqual(4);
    // Refs are drawn where they point, rather than listed beside a subject.
    expect(screen.getByText(/HEAD -> main/)).toBeInTheDocument();
    // The subjects are not drawn: this is a map, and it reads one commit at a time below.
    expect(screen.queryByText("First commit")).not.toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it("shows what a commit did when its dot is clicked", async () => {
    const { container } = inStore(<GraphView />);
    await screen.findByText(/4 commits/);

    const targets = container.querySelectorAll('circle[fill="transparent"]');
    // The newest commit is the merge, and it is the last one laid out.
    fireEvent.click(targets[0]!);

    await waitFor(() => expect(api.commitGet).toHaveBeenCalledWith(1, commits[0]!.hash));
    expect(await screen.findByText("Merge the side branch")).toBeInTheDocument();
    expect(screen.getByText("Merge")).toBeInTheDocument();
    expect(await screen.findByText("src/main.rs")).toBeInTheDocument();
  });

  it("zooms out and back again", async () => {
    inStore(<GraphView />);
    await screen.findByText(/4 commits/);
    expect(screen.getByText("100%")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    expect(screen.getByText("70%")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset zoom" }));
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("lights up the path a commit grew along, and leaves the rest of the tree dim", async () => {
    const { container } = inStore(<GraphView />);
    await screen.findByText(/4 commits/);

    // Nothing is picked, so nothing is dimmed.
    const dimmedBefore = [...container.querySelectorAll("[data-limb]")].filter(
      (g) => Number(g.getAttribute("opacity")) < 1,
    );
    expect(dimmedBefore).toHaveLength(0);

    const targets = container.querySelectorAll('circle[fill="transparent"]');
    // The merge is the newest commit; its path back to the root is main, not the side branch.
    fireEvent.click(targets[0]!);

    // Everything that is not on that path is faded back, so the path itself reads as a path.
    await waitFor(() => {
      const dimmed = [...container.querySelectorAll("[data-limb]")].filter(
        (g) => Number(g.getAttribute("opacity")) < 1,
      );
      expect(dimmed.length).toBeGreaterThan(0);
    });
  });

  it("puts a leaf on every branch tip", async () => {
    const { container } = inStore(<GraphView />);
    await screen.findByText(/4 commits/);

    // Two tips here: the merge (newest on main) and the side branch's own last commit, which is
    // the merge's second parent and so has nothing growing above it on first parents.
    const leaves = container.querySelectorAll('g[transform^="translate"]');
    expect(leaves.length).toBeGreaterThanOrEqual(2);
  });

  it("says so when there is nothing to draw", async () => {
    api.log.mockResolvedValue({ commits: [], hasMore: false });
    inStore(<GraphView />);

    expect(await screen.findByText("Nothing has grown yet")).toBeInTheDocument();
  });
});
