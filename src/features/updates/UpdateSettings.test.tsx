import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PastRelease } from "@/bindings/PastRelease";
import { AppStoreProvider } from "@/store/AppStore";
import { repo, settings, status } from "@/test/fixtures";
import { UpdateProvider } from "./UpdateProvider";
import { UpdateSettings } from "./UpdateSettings";

const api = vi.hoisted(() => ({
  settingsGet: vi.fn(),
  settingsSave: vi.fn(),
  repoList: vi.fn(),
  appInfo: vi.fn(),
  repoOpen: vi.fn(),
  status: vi.fn(),
  updateSupport: vi.fn(),
  updateVersions: vi.fn(),
  updateNewest: vi.fn(),
}));
const openLink = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ api, onProgress: () => Promise.resolve(() => {}) }));
vi.mock("@/lib/links", () => ({ openLink, LINK_FAILED_EVENT: "gitpilot:link-failed" }));
vi.mock("@tauri-apps/plugin-updater", () => ({ check: vi.fn(() => Promise.resolve(null)) }));
vi.mock("@tauri-apps/plugin-process", () => ({ relaunch: vi.fn() }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

const release = (over: Partial<PastRelease>): PastRelease => ({
  version: "0.7.3",
  tag: "v0.7.3",
  name: "GitPilot v0.7.3",
  publishedAt: "2026-11-18T17:33:41Z",
  prerelease: false,
  newer: false,
  assetUrl: "https://example.test/GitPilot_0.7.3_x64-setup.exe",
  assetName: "GitPilot_0.7.3_x64-setup.exe",
  assetSize: 4_200_000,
  pageUrl: "https://example.test/releases/tag/v0.7.3",
  current: false,
  ...over,
});

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  openLink.mockReset();
  api.settingsGet.mockResolvedValue(settings);
  api.settingsSave.mockImplementation((s: unknown) => Promise.resolve(s));
  api.repoList.mockResolvedValue([repo]);
  api.appInfo.mockResolvedValue({ version: "0.8.0", os: "windows", gitPath: "git", gitVersion: "2.43.0", gitError: null, globalIdentity: null, dataDir: "/d" });
  api.repoOpen.mockResolvedValue(repo);
  api.status.mockResolvedValue(status([]));
  api.updateSupport.mockResolvedValue({ canInstall: true, installKind: "nsis", note: null });
  api.updateVersions.mockResolvedValue([
    release({ version: "0.8.0", tag: "v0.8.0", name: "GitPilot v0.8.0", current: true, assetName: "GitPilot_0.8.0_x64-setup.exe" }),
    release({}),
    release({ version: "0.7.2", tag: "v0.7.2", name: "GitPilot v0.7.2", assetUrl: null, assetName: null, assetSize: null }),
  ]);
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});

const mount = () =>
  render(
    <AppStoreProvider>
      <UpdateProvider>
        <UpdateSettings />
      </UpdateProvider>
    </AppStoreProvider>,
  );

describe("Other versions", () => {
  it("is out of the way until it is asked for", async () => {
    mount();
    expect(await screen.findByRole("button", { name: /Other versions/ })).toBeInTheDocument();
    expect(api.updateVersions).not.toHaveBeenCalled();
  });

  it("offers the file for the way this copy was installed, and nothing to re-install what is running", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: /Other versions/ }));

    await waitFor(() => expect(api.updateVersions).toHaveBeenCalled());
    expect(await screen.findByText("GitPilot v0.7.3")).toBeInTheDocument();
    // The running version is marked and cannot be "downloaded" again.
    expect(screen.getByText(/running now/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Installed" })).toBeDisabled();
    // A release with no file for this install says so rather than offering the wrong one.
    expect(screen.getByText("No file for this install")).toBeInTheDocument();
  });

  it("hands the download to the browser rather than installing it", async () => {
    mount();
    fireEvent.click(await screen.findByRole("button", { name: /Other versions/ }));
    await screen.findByText("GitPilot v0.7.3");

    fireEvent.click(screen.getAllByRole("button", { name: /Go back to this|Upgrade/ })[0]!);

    expect(openLink).toHaveBeenCalledWith("https://example.test/GitPilot_0.7.3_x64-setup.exe");
  });

  it("says when a version has been turned down, and can take it back", async () => {
    api.settingsGet.mockResolvedValue({ ...settings, skippedUpdate: "0.9.0" });
    mount();

    expect(await screen.findByText(/stay on this version rather than take 0.9.0/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Offer it again" }));

    await waitFor(() => expect(api.settingsSave).toHaveBeenCalledWith(expect.objectContaining({ skippedUpdate: "" })));
  });
});

describe("Pre-releases", () => {
  test("are off until the user turns them on, and saving says so", async () => {
    render(
      <AppStoreProvider>
        <UpdateProvider>
          <UpdateSettings />
        </UpdateProvider>
      </AppStoreProvider>,
    );
    const toggle = await screen.findByRole("switch", { name: /Offer pre-releases/ });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggle);
    await waitFor(() => expect(api.settingsSave).toHaveBeenCalled());
    const saved = api.settingsSave.mock.calls.at(-1)![0] as { prereleaseUpdates: boolean };
    expect(saved.prereleaseUpdates).toBe(true);
  });

  test("a version newer than this one is offered as an upgrade, not as a step back", async () => {
    api.updateVersions.mockResolvedValue([
      release({ version: "0.9.0-beta.1", tag: "v0.9.0-beta.1", name: "GitPilot v0.9.0-beta.1", prerelease: true, newer: true }),
      release({ current: true }),
    ]);
    render(
      <AppStoreProvider>
        <UpdateProvider>
          <UpdateSettings />
        </UpdateProvider>
      </AppStoreProvider>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /Other versions/ }));
    expect(await screen.findByRole("button", { name: "Upgrade" })).toBeInTheDocument();
    expect(screen.getAllByText(/pre-release/).length).toBeGreaterThan(0);
  });
});
