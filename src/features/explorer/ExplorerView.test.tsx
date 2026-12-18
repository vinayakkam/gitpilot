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
  fileOpenDefault: vi.fn(),
  agentsRunning: vi.fn(),
  diffFile: vi.fn(),
  log: vi.fn(),
  commitGet: vi.fn(),
  fileAttribution: vi.fn(),
  creditScan: vi.fn(),
  creditStrip: vi.fn(),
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
const inSrc = [entry("main.rs", { path: "src/main.rs", size: 300 }), entry("Guide.pdf", { path: "src/Guide.pdf", size: 9000 })];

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
    gap: null,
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

// jsdom has <dialog> but not showModal, as the other dialog tests also work around.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};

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

  it("marks a closed folder that has changes inside, and how many", async () => {
    api.status.mockResolvedValue(
      status([
        { path: "src/main.rs", area: "unstaged", change: "modified", conflict: null, origPath: null },
        { path: "src/deep/new.rs", area: "untracked", change: "untracked", conflict: null, origPath: null },
      ] as never),
    );
    inStore(<ExplorerView />);
    expect(await screen.findByLabelText("2 changed files inside")).toBeInTheDocument();
    // Nothing had to be opened to find that out.
    expect(api.treeList).not.toHaveBeenCalledWith(1, "src");
  });

  it("the Changed view lists every changed file, deleted ones too, with folders open", async () => {
    api.status.mockResolvedValue(
      status([
        { path: "README.md", area: "unstaged", change: "modified", conflict: null, origPath: null },
        { path: "src/gone.rs", area: "unstaged", change: "deleted", conflict: null, origPath: null },
        { path: "src/gone.rs", area: "staged", change: "modified", conflict: null, origPath: null },
      ] as never),
    );
    inStore(<ExplorerView />);
    fireEvent.click(await screen.findByRole("radio", { name: "Changed (2)" }));
    expect(await screen.findByText("gone.rs")).toBeInTheDocument();
    expect(screen.getByLabelText("Deleted")).toBeInTheDocument();
    expect(screen.getByText("README.md")).toBeInTheDocument();
    // Unchanged files are not in this view.
    expect(screen.queryByText("notes.txt")).toBeNull();
    // A folder can still be folded.
    fireEvent.click(screen.getByText("src"));
    await waitFor(() => expect(screen.queryByText("gone.rs")).toBeNull());
  });

  it("the Changed view says so when nothing is changed", async () => {
    api.status.mockResolvedValue(status([] as never));
    inStore(<ExplorerView />);
    fireEvent.click(await screen.findByRole("radio", { name: "Changed" }));
    expect(await screen.findByText("Nothing is changed")).toBeInTheDocument();
  });

  it("a PDF opens in the PDF reader, code in the editor", async () => {
    api.fileOpenDefault.mockResolvedValue(undefined);
    api.editorOpen.mockResolvedValue(undefined);
    inStore(<ExplorerView />);
    fireEvent.click(await screen.findByText("src"));
    fireEvent.doubleClick(await screen.findByText("Guide.pdf"));
    await waitFor(() => expect(api.fileOpenDefault).toHaveBeenCalledWith(1, "src/Guide.pdf"));
    expect(api.editorOpen).not.toHaveBeenCalled();
    fireEvent.doubleClick(screen.getByText("main.rs"));
    await waitFor(() => expect(api.editorOpen).toHaveBeenCalledWith(1, "src/main.rs", null));
    expect(api.fileOpenDefault).toHaveBeenCalledTimes(1);
  });

  describe("with token burner mode on", () => {
    const addLines = (adds: string[]) => ({
      ...diff,
      binary: false,
      additions: adds.length,
      deletions: 0,
      hunks: [{ header: "@@", oldStart: 1, oldLines: 0, newStart: 1, newLines: adds.length, section: "", lines: adds.map((content, i) => ({ kind: "add", content, oldNo: null, newNo: i + 1, crlf: false })) }],
    });

    beforeEach(() => {
      api.settingsGet.mockResolvedValue({ ...settings, tokenBurner: true });
      api.status.mockResolvedValue(status([{ path: "README.md", area: "unstaged", change: "modified", conflict: null, origPath: null }] as never));
      api.diffFile.mockResolvedValue(addLines(["first"]));
    });

    it("has a Live tab that names the agent at work and marks the file it is writing", async () => {
      api.agentsRunning.mockResolvedValue([{ id: "claudeCode", name: "Claude Code", pid: 42, started: Math.floor(Date.now() / 1000) - 120, folder: "" }]);
      const { container } = inStore(<ExplorerView />);
      // No file picked: Files shows the live view instead of "Pick a file".
      const agents = await screen.findByRole("list", { name: "Coding agents at work here" });
      expect(agents.textContent).toMatch(/Claude Code/);
      expect(agents.textContent).toMatch(/started 2 min ago/);
      await screen.findByText("README.md", { selector: "[aria-label='Files being worked on'] *" });
      // The agent writes a line.
      api.diffFile.mockResolvedValue(addLines(["first", "a line Claude wrote"]));
      // While it is played back the file is credited to the agent...
      expect(await screen.findByText("Claude Code is writing this", {}, { timeout: 5000 })).toBeInTheDocument();
      expect(screen.getAllByLabelText("being written by Claude Code").length).toBeGreaterThan(0);
      // ...and the line is written out in full.
      expect(await screen.findByText("a line Claude wrote", {}, { timeout: 5000 })).toBeInTheDocument();
      await expectNoAxeViolations(container);
    });

    it("a file that gets its first change after watching began counts as being written", async () => {
      api.agentsRunning.mockResolvedValue([{ id: "openCode", name: "OpenCode", pid: 7, started: Math.floor(Date.now() / 1000), folder: "" }]);
      api.status.mockResolvedValue(status([] as never));
      inStore(<ExplorerView />);
      await screen.findByText("No changed files.");
      api.status.mockResolvedValue(status([{ path: "src/main.rs", area: "unstaged", change: "modified", conflict: null, origPath: null }] as never));
      api.diffFile.mockResolvedValue(addLines(["brand new line"]));
      expect(await screen.findByText("OpenCode is writing this", {}, { timeout: 5000 })).toBeInTheDocument();
      expect(screen.getByText(/tokens burned/).textContent).not.toMatch(/^0 tokens/);
      // The activity list says who wrote what, and the agent's chip carries its tally.
      const activity = screen.getByRole("list", { name: "Activity" });
      expect(activity.textContent).toMatch(/OpenCode in main\.rs\+1−0/);
      expect(screen.getByRole("list", { name: "Coding agents at work here" }).textContent).toMatch(/\d+ tokens/);
      // Pause holds the count; Reset brings it back to zero.
      fireEvent.click(screen.getByRole("button", { name: "Pause" }));
      expect(screen.getByText(/· paused/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Resume" }));
      fireEvent.click(screen.getByRole("button", { name: "Reset" }));
      expect(screen.getByText(/tokens burned/).textContent).toMatch(/^0 tokens/);
      expect(screen.getByText("Nothing written since watching began.")).toBeInTheDocument();
    });

    it("with no agent running, a change is yours", async () => {
      api.agentsRunning.mockResolvedValue([]);
      inStore(<ExplorerView />);
      expect(await screen.findByText(/No coding agent is running in this repository/)).toBeInTheDocument();
    });

    it("a picked file gets a Live tab beside History", async () => {
      api.agentsRunning.mockResolvedValue([]);
      inStore(<ExplorerView />);
      fireEvent.click(await screen.findByText("README.md", { selector: "[role=treeitem] *" }));
      fireEvent.click(await screen.findByRole("radio", { name: "Live" }));
      expect(await screen.findByRole("region", { name: "Live" })).toBeInTheDocument();
    });
  });

  it("without token burner mode there is no Live tab and no process list is read", async () => {
    inStore(<ExplorerView />);
    fireEvent.click(await screen.findByText("README.md"));
    await screen.findByRole("radio", { name: "History" });
    expect(screen.queryByRole("radio", { name: "Live" })).toBeNull();
    expect(api.agentsRunning).not.toHaveBeenCalled();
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
    expect(screen.getByText(/was src\/old\.rs/)).toBeInTheDocument();
    expect(screen.getByText("+12")).toBeInTheDocument();
    expect(screen.getByText("−3")).toBeInTheDocument();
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

  it("filters down to matching files and drops folders with nothing in them", async () => {
    inStore(<ExplorerView />);
    fireEvent.click(await screen.findByText("src"));
    await screen.findByText("main.rs");

    fireEvent.change(screen.getByLabelText("Filter files"), { target: { value: "main" } });

    // The match stays, with the folder that holds it; everything else goes.
    expect(screen.getByText("main.rs")).toBeInTheDocument();
    expect(screen.getByText("src")).toBeInTheDocument();
    expect(screen.queryByText("README.md")).not.toBeInTheDocument();
    // A folder with no match inside it is not left standing empty.
    expect(screen.queryByText("build")).not.toBeInTheDocument();
    expect(screen.getByText(/1 matching/)).toBeInTheDocument();
  });

  it("collapses every folder at once", async () => {
    inStore(<ExplorerView />);
    fireEvent.click(await screen.findByText("src"));
    expect(await screen.findByText("main.rs")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Collapse every folder" }));

    expect(screen.queryByText("main.rs")).not.toBeInTheDocument();
    expect(screen.getByText("src")).toBeInTheDocument();
  });

  it("explains itself instead of failing when blame has nothing to say about a file", async () => {
    // A file that was never committed used to arrive here as `fatal: no such path … in HEAD`.
    api.fileAttribution.mockResolvedValue({
      gap: "untracked",
      totalLines: 0,
      agentLines: 0,
      truncated: false,
      shares: [],
    });
    inStore(<ExplorerView />);
    fireEvent.click(await screen.findByText("notes.txt"));
    fireEvent.click(screen.getByRole("radio", { name: "Who wrote it" }));

    expect(await screen.findByText("Not committed yet")).toBeInTheDocument();
    expect(screen.queryByText(/fatal/)).not.toBeInTheDocument();
  });

  it("offers to take the agent credits out when an agent is credited", async () => {
    api.creditScan.mockResolvedValue({ commits: [], scanned: 0, hasMerge: false, base: null });
    inStore(<ExplorerView />);
    fireEvent.click(await screen.findByText("README.md"));
    fireEvent.click(screen.getByRole("radio", { name: "Who wrote it" }));

    expect(await screen.findByText(/of this file .* comes from a commit that credits an agent/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Remove agent credits/ }));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await waitFor(() => expect(api.creditScan).toHaveBeenCalled());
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
