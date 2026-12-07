import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TreeEntry } from "@/bindings/TreeEntry";
import { AppStoreProvider } from "@/store/AppStore";
import { expectNoAxeViolations } from "@/test/axe";
import { repo, settings, status } from "@/test/fixtures";
import { ExplorerView, fileSize } from "./ExplorerView";

const api = vi.hoisted(() => ({
  settingsGet: vi.fn(),
  repoList: vi.fn(),
  appInfo: vi.fn(),
  repoOpen: vi.fn(),
  status: vi.fn(),
  treeList: vi.fn(),
  fileTimeline: vi.fn(),
  commitDiffFile: vi.fn(),
  editorOpen: vi.fn(),
  fileAttribution: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api, onProgress: () => Promise.resolve(() => {}) }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn(() => Promise.resolve()) }));

const entry = (name: string, over: Partial<TreeEntry> = {}): TreeEntry => ({
  name,
  path: name,
  dir: false,
  tracked: true,
  ignored: false,
  size: 120,
  link: false,
  ...over,
});

const top = [
  entry("src", { dir: true, size: null }),
  entry("build", { dir: true, size: null, tracked: false, ignored: true }),
  entry("README.md", { size: 2048 }),
  entry("notes.txt", { tracked: false }),
];
const inSrc = [entry("main.rs", { path: "src/main.rs", size: 300 })];

const change = {
  hash: "a".repeat(40),
  short: "aaaaaaa",
  author: "Ada",
  email: "ada@example.com",
  when: 1_763_200_000,
  subject: "Teach the parser about tabs",
  path: "src/main.rs",
  origPath: "src/old.rs",
  kind: "renamed",
  added: 12,
  removed: 3,
  binary: false,
};

const diff = {
  oldPath: "src/old.rs",
  newPath: "src/main.rs",
  binary: false,
  hunks: [{ header: "@@ -1 +1 @@", oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: [{ kind: "add", content: "fn main() {}", oldLine: null, newLine: 1 }] }],
  truncated: false,
  hunkActions: false,
  conflictView: false,
  image: null,
  oldImage: null,
};

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.settingsGet.mockResolvedValue(settings);
  api.repoList.mockResolvedValue([repo]);
  api.appInfo.mockResolvedValue({ version: "0.8.0", os: "linux", gitPath: "git", gitVersion: "2.43.0", gitError: null, globalIdentity: null, dataDir: "/d" });
  api.repoOpen.mockResolvedValue(repo);
  api.status.mockResolvedValue(status([{ path: "README.md", area: "unstaged", change: "modified", conflict: null, origPath: null }] as never));
  api.treeList.mockImplementation((_id: number, path: string | null) => Promise.resolve(path === null ? top : inSrc));
  api.fileTimeline.mockResolvedValue({ changes: [change], hasMore: false });
  api.commitDiffFile.mockResolvedValue(diff);
  api.fileAttribution.mockResolvedValue({
    totalLines: 100,
    agentLines: 30,
    truncated: false,
    shares: [
      { who: "Ada", agent: false, lines: 70, commits: 4 },
      { who: "Claude Code", agent: true, lines: 30, commits: 2 },
    ],
  });
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});

const inStore = (ui: React.ReactNode) => render(<AppStoreProvider>{ui}</AppStoreProvider>);

describe("ExplorerView", () => {
  it("lists the top folder and says what Git thinks of each entry", async () => {
    const { container } = inStore(<ExplorerView />);

    expect(await screen.findByText("src")).toBeInTheDocument();
    expect(screen.getByText("README.md")).toBeInTheDocument();
    // The working-tree change wins over "tracked", so a changed file reads as changed.
    expect(screen.getByLabelText("Modified")).toBeInTheDocument();
    // A file Git has never seen is marked, not quietly shown as if it were committed.
    expect(screen.getByLabelText("Untracked (new file)")).toBeInTheDocument();
    expect(screen.getByText("2.0 kB")).toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it("expands a folder only when it is opened", async () => {
    inStore(<ExplorerView />);
    await screen.findByText("src");
    expect(api.treeList).not.toHaveBeenCalledWith(1, "src");

    fireEvent.click(screen.getByText("src"));

    await waitFor(() => expect(api.treeList).toHaveBeenCalledWith(1, "src"));
    expect(await screen.findByText("main.rs")).toBeInTheDocument();
  });

  it("shows a file's history when it is picked, with the name it had before", async () => {
    inStore(<ExplorerView />);
    fireEvent.click(await screen.findByText("src"));
    fireEvent.click(await screen.findByText("main.rs"));

    await waitFor(() => expect(api.fileTimeline).toHaveBeenCalledWith(1, "src/main.rs", 40));
    expect(await screen.findByText("Teach the parser about tabs")).toBeInTheDocument();
    expect(screen.getByText("← src/old.rs")).toBeInTheDocument();
    expect(screen.getByText("+12")).toBeInTheDocument();
    // The diff shown is the one for the path the file had at that commit.
    await waitFor(() => expect(api.commitDiffFile).toHaveBeenCalledWith(1, "a".repeat(40), "src/main.rs", "src/old.rs"));
  });

  it("opens the picked file in the editor", async () => {
    api.editorOpen.mockResolvedValue(undefined);
    inStore(<ExplorerView />);
    fireEvent.click(await screen.findByText("README.md"));

    fireEvent.click(await screen.findByRole("button", { name: "Open in editor" }));

    await waitFor(() => expect(api.editorOpen).toHaveBeenCalledWith(1, "README.md", null));
  });

  it("says so when a file has no history at all", async () => {
    api.fileTimeline.mockResolvedValue({ changes: [], hasMore: false });
    inStore(<ExplorerView />);
    fireEvent.click(await screen.findByText("notes.txt"));

    expect(await screen.findByText("No commits yet")).toBeInTheDocument();
  });
});

describe("Who wrote it", () => {
  it("says how much of the file comes from a commit that credits an agent", async () => {
    inStore(<ExplorerView />);
    fireEvent.click(await screen.findByText("README.md"));
    fireEvent.click(await screen.findByRole("radio", { name: "Who wrote it" }));

    await waitFor(() => expect(api.fileAttribution).toHaveBeenCalledWith(1, "README.md"));
    expect(await screen.findByText(/30 lines of 100/)).toBeInTheDocument();
    expect(screen.getAllByText("30%").length).toBeGreaterThan(0);
    expect(screen.getByText("Claude Code")).toBeInTheDocument();
    expect(screen.getByLabelText("An agent")).toBeInTheDocument();
    expect(screen.getByLabelText("A person")).toBeInTheDocument();
  });

  it("says plainly when nothing in the history credits an agent", async () => {
    api.fileAttribution.mockResolvedValue({
      totalLines: 42,
      agentLines: 0,
      truncated: false,
      shares: [{ who: "Ada", agent: false, lines: 42, commits: 3 }],
    });
    inStore(<ExplorerView />);
    fireEvent.click(await screen.findByText("README.md"));
    fireEvent.click(await screen.findByRole("radio", { name: "Who wrote it" }));

    expect(await screen.findByText(/No commit behind this file says an agent had a hand in it/)).toBeInTheDocument();
  });
});

describe("fileSize", () => {
  it("reads the way a person would say it", () => {
    expect(fileSize(0)).toBe("0 B");
    expect(fileSize(999)).toBe("999 B");
    expect(fileSize(1024)).toBe("1.0 kB");
    expect(fileSize(20_480)).toBe("20 kB");
    expect(fileSize(5_242_880)).toBe("5.0 MB");
  });
});
