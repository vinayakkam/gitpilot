import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AppStoreProvider } from "@/store/AppStore";
import { Toaster } from "@/components/layout/Toaster";
import { repo, settings, status } from "@/test/fixtures";
import { expectNoAxeViolations } from "@/test/axe";
import { clearRecentErrors, recordError } from "@/lib/recentErrors";
import { SettingsBackup } from "./SettingsBackup";
import { Diagnostics } from "./Diagnostics";

const api = vi.hoisted(() => ({
  settingsGet: vi.fn(),
  repoList: vi.fn(),
  appInfo: vi.fn(),
  repoOpen: vi.fn(),
  status: vi.fn(),
  settingsExport: vi.fn(),
  settingsImport: vi.fn(),
  diagnosticsReport: vi.fn(),
}));
const dialog = vi.hoisted(() => ({ open: vi.fn() }));
const clipboard = vi.hoisted(() => ({ writeText: vi.fn() }));
vi.mock("@/lib/api", () => ({ api, onProgress: () => Promise.resolve(() => {}) }));
vi.mock("@tauri-apps/plugin-dialog", () => dialog);
vi.mock("@tauri-apps/plugin-clipboard-manager", () => clipboard);
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  dialog.open.mockReset();
  clipboard.writeText.mockReset().mockResolvedValue(undefined);
  clearRecentErrors();
  api.settingsGet.mockResolvedValue(settings);
  api.repoList.mockResolvedValue([repo]);
  api.appInfo.mockResolvedValue({ version: "0.9.0", os: "linux", gitPath: "git", gitVersion: "2.43.0", gitError: null, globalIdentity: null, dataDir: "/d" });
  api.repoOpen.mockResolvedValue(repo);
  api.status.mockResolvedValue(status([]));
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});

const inStore = (ui: React.ReactNode) =>
  render(
    <AppStoreProvider>
      {ui}
      <Toaster />
    </AppStoreProvider>,
  );

test("export says where the file went", async () => {
  api.settingsExport.mockResolvedValue("/home/me/Downloads/gitpilot-settings-2026-12-28.json");
  const { container } = inStore(<SettingsBackup />);
  fireEvent.click(screen.getByRole("button", { name: "Export settings" }));
  expect(await screen.findByText("Settings exported")).toBeTruthy();
  expect(screen.getByText("/home/me/Downloads/gitpilot-settings-2026-12-28.json")).toBeTruthy();
  await expectNoAxeViolations(container);
});

test("import sends the chosen file and does nothing when the picker is closed", async () => {
  dialog.open.mockResolvedValueOnce(null);
  inStore(<SettingsBackup />);
  fireEvent.click(screen.getByRole("button", { name: "Import settings…" }));
  await waitFor(() => expect(dialog.open).toHaveBeenCalled());
  expect(api.settingsImport).not.toHaveBeenCalled();

  dialog.open.mockResolvedValueOnce("/tmp/s.json");
  api.settingsImport.mockResolvedValue(settings);
  fireEvent.click(screen.getByRole("button", { name: "Import settings…" }));
  expect(await screen.findByText("Settings imported")).toBeTruthy();
  expect(api.settingsImport).toHaveBeenCalledWith("/tmp/s.json");
});

test("a file that isn't ours is refused in plain words", async () => {
  dialog.open.mockResolvedValue("/tmp/package.json");
  api.settingsImport.mockRejectedValue({ kind: "invalidInput", message: "This isn't a GitPilot settings file.", detail: null });
  inStore(<SettingsBackup />);
  fireEvent.click(screen.getByRole("button", { name: "Import settings…" }));
  expect(await screen.findByText("This isn't a GitPilot settings file.")).toBeTruthy();
});

test("copy diagnostics sends the errors shown so far and puts the report on the clipboard", async () => {
  recordError("Push failed", { kind: "authFailed", message: "Sign-in refused.", detail: null });
  api.diagnosticsReport.mockResolvedValue("GitPilot diagnostics\n…");
  const { container } = inStore(<Diagnostics />);
  fireEvent.click(screen.getByRole("button", { name: "Copy diagnostics" }));
  expect(await screen.findByText("Diagnostics copied")).toBeTruthy();
  expect(api.diagnosticsReport.mock.calls[0]?.[0]).toEqual([expect.objectContaining({ title: "Push failed", kind: "authFailed" })]);
  expect(clipboard.writeText).toHaveBeenCalledWith("GitPilot diagnostics\n…");
  await expectNoAxeViolations(container);
});
