import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AppStoreProvider } from "@/store/AppStore";
import { expectNoAxeViolations } from "@/test/axe";
import { repo, settings, status } from "@/test/fixtures";
import { ComputersView } from "./ComputersView";

const api = vi.hoisted(() => ({
  settingsGet: vi.fn(),
  repoList: vi.fn(),
  appInfo: vi.fn(),
  repoOpen: vi.fn(),
  status: vi.fn(),
  remoteControlList: vi.fn(),
  remoteControlAdd: vi.fn(),
  remoteControlRemove: vi.fn(),
  remoteControlRun: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api, onProgress: () => Promise.resolve(() => {}) }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn(() => Promise.resolve()) }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };

const laptop = {
  device: "dxyz789",
  name: "Workshop PC",
  channelId: "chan",
  addedAt: 1_763_300_000,
  lastOk: 1_763_300_500,
  seqOut: 4,
};

const overview = {
  computer: "WORKSHOP",
  repos: [{ id: 7, name: "far-repo", branch: "main", ahead: 1, behind: 0, changed: 2, conflicts: 0, state: "clean" }],
};

const detail = {
  id: 7,
  name: "far-repo",
  branch: "main",
  ahead: 1,
  behind: 0,
  changed: 2,
  conflicts: 0,
  state: "clean",
  files: [
    { path: "src/main.rs", area: "staged", change: "modified", conflict: null },
    { path: "notes.txt", area: "untracked", change: "added", conflict: null },
  ],
  commits: [{ hash: "a".repeat(40), shortHash: "aaaaaaa", subject: "Add a readme", author: "Me", time: 1_763_200_000 }],
};

const ok = (data: unknown, message = "done") => ({ ok: true, message, kind: null, detail: null, data });

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.settingsGet.mockResolvedValue(settings);
  api.repoList.mockResolvedValue([repo]);
  api.appInfo.mockResolvedValue({ version: "0.8.0", os: "linux", gitPath: "git", gitVersion: "2.43.0", gitError: null, globalIdentity: null, dataDir: "/d" });
  api.repoOpen.mockResolvedValue(repo);
  api.status.mockResolvedValue(status([]));
  api.remoteControlList.mockResolvedValue([laptop]);
  api.remoteControlRun.mockImplementation((_device: string, command: { cmd: string }) =>
    Promise.resolve(command.cmd === "list" ? ok(overview, "1 repository") : ok(detail, "far-repo")),
  );
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});

const inStore = (ui: React.ReactNode) => render(<AppStoreProvider>{ui}</AppStoreProvider>);

describe("ComputersView", () => {
  it("explains how to link one when there are none", async () => {
    api.remoteControlList.mockResolvedValue([]);
    inStore(<ComputersView />);

    expect(await screen.findByText("No other computers yet")).toBeInTheDocument();
    expect(screen.getByText(/same relay the phone app uses/)).toBeInTheDocument();
  });

  it("lists the far computer's repositories and opens one", async () => {
    inStore(<ComputersView />);

    fireEvent.click(await screen.findByRole("button", { name: /far-repo/ }));

    await waitFor(() => expect(api.remoteControlRun).toHaveBeenCalledWith("dxyz789", { cmd: "open", repo: 7 }));
    expect(await screen.findByText("src/main.rs")).toBeInTheDocument();
    expect(screen.getByText("Add a readme")).toBeInTheDocument();
  });

  it("stages a file on the far computer", async () => {
    inStore(<ComputersView />);
    fireEvent.click(await screen.findByRole("button", { name: /far-repo/ }));
    await screen.findByText("notes.txt");

    fireEvent.click(screen.getByRole("button", { name: "Stage" }));

    await waitFor(() =>
      expect(api.remoteControlRun).toHaveBeenCalledWith("dxyz789", { cmd: "stage", repo: 7, paths: ["notes.txt"] }),
    );
  });

  it("shows the far computer's refusal as it was worded there", async () => {
    inStore(<ComputersView />);
    fireEvent.click(await screen.findByRole("button", { name: /far-repo/ }));
    await screen.findByText("src/main.rs");
    api.remoteControlRun.mockResolvedValue({
      ok: false,
      message: "Not allowed yet: say yes on the computer, or turn this on in Settings → Remote control. (push to the remote)",
      kind: "permissionDenied",
      detail: null,
      data: null,
    });

    fireEvent.click(screen.getByRole("button", { name: "Push" }));

    expect(await screen.findByText(/Not allowed yet/)).toBeInTheDocument();
  });

  it("adds a computer from a pasted code", async () => {
    api.remoteControlAdd.mockResolvedValue({ ...laptop, device: "dnew", name: "Studio" });
    inStore(<ComputersView />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a computer" }));

    fireEvent.change(await screen.findByLabelText("Pairing code"), {
      target: { value: "https://olittechnologies.co.in/remote/#k=abc" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() =>
      expect(api.remoteControlAdd).toHaveBeenCalledWith("https://olittechnologies.co.in/remote/#k=abc", ""),
    );
  });

  it("has no accessibility violations", async () => {
    const { container } = inStore(<ComputersView />);
    await screen.findByRole("button", { name: /far-repo/ });
    await expectNoAxeViolations(container);
  });
});
