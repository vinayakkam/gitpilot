import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AppStoreProvider } from "@/store/AppStore";
import { repo, settings, status } from "@/test/fixtures";
import { RepoToolbar } from "./RepoToolbar";

const api = vi.hoisted(() => ({
  settingsGet: vi.fn(),
  repoList: vi.fn(),
  appInfo: vi.fn(),
  repoOpen: vi.fn(),
  status: vi.fn(),
  remotes: vi.fn(),
  branches: vi.fn(),
  branchSwitch: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api, onProgress: () => Promise.resolve(() => {}) }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));

beforeAll(() => {
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };
});
beforeEach(() => {
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
  Object.values(api).forEach((f) => f.mockReset().mockResolvedValue(undefined));
  api.settingsGet.mockResolvedValue(settings);
  api.repoList.mockResolvedValue([repo]);
  api.remotes.mockResolvedValue([]);
  api.branches.mockResolvedValue(["main", "dev"].map((name) => ({ name, fullRef: `refs/heads/${name}`, isRemote: false, isCurrent: name === "main" })));
});

const pickDev = async () => {
  render(<AppStoreProvider><RepoToolbar /></AppStoreProvider>);
  await waitFor(() => expect(screen.getByRole("button", { name: /Current branch: main/ })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: /Current branch: main/ }));
  fireEvent.click(await screen.findByRole("option", { name: "dev" }));
};

describe("switching branches from the toolbar", () => {
  it("asks what to do with uncommitted changes, rather than quietly doing nothing", async () => {
    api.status.mockResolvedValue(status([{ path: "a.txt", origPath: null, area: "unstaged", change: "modified", conflict: null, submodule: false, ignored: false }]));
    await pickDev();
    fireEvent.click(await screen.findByRole("button", { name: "Bring changes along" }));
    await waitFor(() => expect(api.branchSwitch).toHaveBeenCalledWith(1, "dev"));
  });

  it("switches straight away when nothing is changed", async () => {
    api.status.mockResolvedValue(status());
    await pickDev();
    await waitFor(() => expect(api.branchSwitch).toHaveBeenCalledWith(1, "dev"));
  });
});
