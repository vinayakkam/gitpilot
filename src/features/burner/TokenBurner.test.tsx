import { act, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { FileEntry } from "@/bindings/FileEntry";
import type { RepoStatus } from "@/bindings/RepoStatus";
import { RepoToolbar } from "@/components/layout/RepoToolbar";
import { Sidebar } from "@/components/layout/Sidebar";
import { Toaster } from "@/components/layout/Toaster";
import { ChangesView } from "@/features/changes/ChangesView";
import { RepoActionsProvider } from "@/features/onboarding/RepoActions";
import { AppStoreProvider, useStore } from "@/store/AppStore";
import { expectNoAxeViolations } from "@/test/axe";
import { repo, settings, status } from "@/test/fixtures";
import { openTokenBurner } from "./openTokenBurner";
import { TokenBurner } from "./TokenBurner";

// The real toolbar, sidebar and Changes page over a pretend repository, so what is tested is the
// pointer pressing GitPilot's own buttons.
const h = vi.hoisted(() => ({ api: {} as Record<string, ReturnType<typeof vi.fn>> }));
vi.mock("@/lib/api", () => ({
  api: new Proxy(h.api, { get: (t, k: string) => t[k] }),
  onProgress: () => Promise.resolve(() => {}),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn(() => Promise.resolve()) }));
vi.mock("./hand", () => ({ byHand: (e: Event) => "by-hand" in e }));
vi.mock("@/features/updates/UpdateNotice", () => ({ UpdateNotice: () => null }));

const api = h.api;
let now: RepoStatus;
const file = (path: string, area: FileEntry["area"]): FileEntry => ({ path, origPath: null, area, change: area === "untracked" ? "untracked" : "modified", conflict: null, submodule: false, ignored: false }) as FileEntry;
const move = (match: (f: FileEntry) => boolean, area: FileEntry["area"]) => {
  now = { ...now, files: now.files.map((f) => (match(f) ? { ...f, area } : f)) };
};

function Page() {
  const { section, page } = useStore();
  return (
    <>
      <Sidebar />
      {page === "repo" && <RepoToolbar />}
      {page === "repo" && section === "changes" ? <ChangesView /> : <p>Page: {page === "repo" ? section : page}</p>}
      <TokenBurner pace={0} />
      <Toaster />
    </>
  );
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
  };
});

beforeEach(() => {
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  for (const k of Object.keys(api)) delete api[k];
  now = status([file("a.txt", "unstaged"), file("src/b.txt", "untracked")]);
  const ok = <T,>(v: T) => vi.fn(async () => v);
  Object.assign(api, {
    settingsGet: ok({ ...settings, tokenBurner: true }),
    settingsSave: vi.fn(async (s) => s),
    repoList: ok([repo]),
    appInfo: ok({}),
    repoOpen: ok(undefined),
    status: vi.fn(async () => now),
    remotes: ok([{ name: "origin", fetchUrl: "", pushUrl: "", hasCredentials: false }]),
    branches: vi.fn(async () => ["main", "dev"].map((name) => ({ name, fullRef: `refs/heads/${name}`, isRemote: false, isCurrent: now.branch.head === name }))),
    diffFile: ok({ binary: false, hunks: [], additions: 0, deletions: 0, image: null, oldImage: null }),
    identityGet: ok({ name: "Ada", email: "ada@example.com" }),
    eolCheck: ok({ issues: [] }),
    lfsStatus: ok({ installed: true, files: [], patterns: [] }),
    stageAll: vi.fn(async () => move(() => true, "staged")),
    stagePaths: vi.fn(async (_: number, p: string[]) => move((f) => p.includes(f.path), "staged")),
    commit: vi.fn(async () => {
      const oid = "f".repeat(40);
      now = { ...now, files: now.files.filter((f) => f.area !== "staged"), branch: { ...now.branch, oid, ahead: 1 } };
      return oid;
    }),
    push: vi.fn(async () => {
      now = { ...now, branch: { ...now.branch, ahead: 0 } };
    }),
    branchCreate: vi.fn(async (_: number, name: string) => {
      now = { ...now, branch: { ...now.branch, head: name } };
    }),
    branchSwitch: vi.fn(async (_: number, name: string) => {
      now = { ...now, branch: { ...now.branch, head: name } };
    }),
    tokenBurnerPlan: vi.fn(),
    voiceTypingOpen: ok(undefined),
  });
});

async function start() {
  const view = render(
    <AppStoreProvider>
      <RepoActionsProvider>
        <Page />
      </RepoActionsProvider>
    </AppStoreProvider>,
  );
  await screen.findByRole("button", { name: /Stage everything/ });
  act(openTokenBurner);
  const bar = await screen.findByRole("region", { name: "Token burner" });
  await waitFor(() => expect(api.branches).toHaveBeenCalled());
  return { bar, view };
}
const ask = (said: string) => {
  fireEvent.change(screen.getByLabelText("What should I do?"), { target: { value: said } });
  fireEvent.submit(screen.getByLabelText("What should I do?").closest("form")!);
};
const HAND = "by-hand";
/** Pages can't make trusted events, so these say who they are from (see the mock of ./hand). */
const trusted = (e: Event) => Object.assign(e, { [HAND]: true });

// One wait here covers several steps of a flight, which takes seconds on a busy machine.
configure({ asyncUtilTimeout: 12_000 });

describe("Token burner", () => {
  it("stages, writes, commits and pushes with the app's own buttons, asking before each lasting step", async () => {
    const { bar } = await start();
    ask("stage everything, commit with message fix the tabs, then push");

    const commit = await within(bar).findByRole("button", { name: "Commit" });
    expect(api.stageAll).toHaveBeenCalledWith(1);
    expect(within(bar).getAllByText("Commit 2 files to main?").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Commit summary")).toHaveValue("Fix the tabs");
    expect(api.commit).not.toHaveBeenCalled();
    fireEvent.click(commit);

    const push = await within(bar).findByRole("button", { name: "Push" });
    expect(api.commit).toHaveBeenCalledWith(1, "Fix the tabs");
    expect(within(bar).getAllByText("Push 1 commit to origin/main?").length).toBeGreaterThan(0);
    expect(api.push).not.toHaveBeenCalled();
    fireEvent.click(push);

    expect(await within(bar).findByText("Done.")).toBeInTheDocument();
    expect(api.push).toHaveBeenCalledTimes(1);
    // Nothing was sent to an AI for any of it.
    expect(api.tokenBurnerPlan).not.toHaveBeenCalled();
  });

  it("does nothing more when the answer is no", async () => {
    const { bar } = await start();
    ask("commit everything saying one, then push");
    fireEvent.click(await within(bar).findByRole("button", { name: "Don't" }));

    expect(await within(bar).findByText("Stopped.")).toBeInTheDocument();
    expect(api.commit).not.toHaveBeenCalled();
    expect(api.push).not.toHaveBeenCalled();
  });

  it("never pushes after a commit that failed", async () => {
    api.commit = vi.fn(async () => {
      throw { kind: "gitFailed", message: "A hook said no.", detail: null };
    });
    const { bar } = await start();
    ask("commit everything saying one, then push");
    fireEvent.click(await within(bar).findByRole("button", { name: "Commit" }));

    expect(await within(bar).findByText(/The commit wasn't made/)).toHaveTextContent("The rest was left.");
    expect(api.push).not.toHaveBeenCalled();
  });

  it("a yes is only for what was shown", async () => {
    const { bar } = await start();
    ask("commit everything saying one");
    const yes = await within(bar).findByRole("button", { name: "Commit" });
    fireEvent.change(screen.getByLabelText("Commit summary"), { target: { value: "Something else" } });
    fireEvent.click(yes);

    expect(await within(bar).findByText(/changed while you were deciding/)).toBeInTheDocument();
    expect(api.commit).not.toHaveBeenCalled();
  });

  it("stages one file even when others are selected", async () => {
    const { bar } = await start();
    fireEvent.click(document.getElementById("file-unstaged:a.txt")!);
    fireEvent.click(document.getElementById("file-untracked:src/b.txt")!, { ctrlKey: true });
    ask("stage b.txt");

    expect(await within(bar).findByText("Done.")).toBeInTheDocument();
    expect(api.stagePaths).toHaveBeenCalledWith(1, ["src/b.txt"]);
  });

  it("pauses when you touch something, and Escape twice stops it", async () => {
    let let_go = () => {};
    api.stageAll = vi.fn(() => new Promise<void>((r) => (let_go = () => (move(() => true, "staged"), r()))));
    const { bar } = await start();
    ask("commit everything saying after the pause");
    await waitFor(() => expect(api.stageAll).toHaveBeenCalled());
    act(() => void document.body.dispatchEvent(trusted(new MouseEvent("pointerdown", { bubbles: true }))));
    expect(within(bar).getByText(/you have the controls/)).toBeInTheDocument();
    await act(async () => let_go());
    // Paused means paused: the next steps wait.
    await act(() => new Promise((r) => setTimeout(r, 300)));
    expect(within(bar).queryByRole("button", { name: "Commit" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Commit summary")).not.toHaveValue("After the pause");

    for (let i = 0; i < 2; i++) act(() => void document.body.dispatchEvent(trusted(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))));
    expect(await within(bar).findByText("Stopped.")).toBeInTheDocument();
    expect(api.commit).not.toHaveBeenCalled();
  });

  it("creates a branch through the real dialog, and hands dialogs it shouldn't answer to you", async () => {
    const { bar } = await start();
    ask("create a branch called try this");
    expect(await within(bar).findByText("Done.")).toBeInTheDocument();
    expect(api.branchCreate).toHaveBeenCalledWith(1, "try-this", null, true);

    // Uncommitted changes: bring them or stash them is the user's choice.
    ask("switch to branch main");
    expect(await within(bar).findByText(/Your turn/)).toBeInTheDocument();
    expect(api.branchSwitch).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Bring changes along" }));
    expect(await within(bar).findByText("Done.")).toBeInTheDocument();
    expect(api.branchSwitch).toHaveBeenCalledWith(1, "main");
  });

  it("only asks the AI when it is on, and carries out what it plans with the same questions", async () => {
    const { bar, view } = await start();
    ask("get this ready for review");
    expect(await within(bar).findByText(/I didn't get/)).toBeInTheDocument();
    expect(api.tokenBurnerPlan).not.toHaveBeenCalled();
    view.unmount();

    api.settingsGet = vi.fn(async () => ({ ...settings, tokenBurner: true, ai: { ...settings.ai, enabled: true, privacyAcknowledged: true } }));
    api.tokenBurnerPlan = vi.fn(async () => ({ steps: [{ kind: "stageAll" }, { kind: "message", text: "Ready for review" }, { kind: "commit" }], say: "", model: "m", tokens: 420 }));
    const again = await start();
    ask("get this ready for review");
    expect(await within(again.bar).findByRole("button", { name: "Commit" })).toBeInTheDocument();
    expect(api.tokenBurnerPlan).toHaveBeenCalledWith(1, "get this ready for review");
    expect(within(again.bar).getByText("about 420 tokens burned")).toBeInTheDocument();
    expect(api.commit).not.toHaveBeenCalled();
  });

  it("says no to what it doesn't do, without the last instruction's steps beside the answer", async () => {
    const { bar } = await start();
    ask("stage everything");
    expect(await within(bar).findByText("Done.")).toBeInTheDocument();
    ask("delete the branch dev");
    expect(within(bar).getByText(/Token burner doesn't delete anything/)).toBeInTheDocument();
    expect(within(bar).queryByRole("list", { name: "Steps" })).not.toBeInTheDocument();
  });

  it("isn't there unless token burner mode is on", async () => {
    api.settingsGet = vi.fn(async () => settings);
    render(
      <AppStoreProvider>
        <RepoActionsProvider>
          <Page />
        </RepoActionsProvider>
      </AppStoreProvider>,
    );
    await screen.findByRole("button", { name: /Stage everything/ });
    act(openTokenBurner);
    expect(screen.queryByRole("region", { name: "Token burner" })).not.toBeInTheDocument();
  });

  it("has no accessibility violations", async () => {
    const { bar } = await start();
    ask("commit everything saying one");
    await within(bar).findByRole("button", { name: "Commit" });
    await expectNoAxeViolations(bar);
  });
});
