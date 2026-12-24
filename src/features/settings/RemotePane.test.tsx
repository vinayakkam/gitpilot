import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AppStoreProvider } from "@/store/AppStore";
import { RemoteApprovals } from "@/features/remote/RemoteApprovals";
import { expectNoAxeViolations } from "@/test/axe";
import { repo, settings, status } from "@/test/fixtures";
import { RemotePane } from "./RemotePane";

const api = vi.hoisted(() => ({
  settingsGet: vi.fn(),
  repoList: vi.fn(),
  appInfo: vi.fn(),
  repoOpen: vi.fn(),
  status: vi.fn(),
  remoteStatus: vi.fn(),
  remoteEnable: vi.fn(),
  remoteActivity: vi.fn(),
  remoteActivityClear: vi.fn(),
  remoteDeviceAllow: vi.fn(),
  remoteDeviceRemove: vi.fn(),
  remoteApprovals: vi.fn(),
  remoteApprovalAnswer: vi.fn(),
  onRemoteActivity: vi.fn(),
  onRemoteApproval: vi.fn(),
  onRemoteApprovalDone: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api, onProgress: () => Promise.resolve(() => {}) }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

const phone = {
  id: "dabc123",
  name: "Pixel",
  channelId: "chan",
  pairedAt: 1_763_300_000,
  lastSeen: 1_763_300_500,
  seqIn: 3,
  seqOut: 3,
  allow: { commit: true, pull: false, push: false },
};

const remoteStatus = {
  enabled: true,
  relayBase: "https://api.olittechnologies.co.in",
  devices: [phone],
  relayOk: true,
  relayError: null,
};

const activity = [
  { id: 2, device: "dabc123", deviceName: "Pixel", command: "push", repo: "acme", outcome: "refused", message: "Refused on the computer. push to the remote", at: 1_763_300_400 },
  { id: 1, device: "dabc123", deviceName: "Pixel", command: "commit", repo: "acme", outcome: "ok", message: "Committed 1a2b3c4", at: 1_763_300_300 },
];

// jsdom has <dialog> but not showModal, as the other dialog tests also work around.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.settingsGet.mockResolvedValue(settings);
  api.repoList.mockResolvedValue([repo]);
  api.appInfo.mockResolvedValue({ version: "0.8.0", os: "linux", gitPath: "git", gitVersion: "2.43.0", gitError: null, globalIdentity: null, dataDir: "/d" });
  api.repoOpen.mockResolvedValue(repo);
  api.status.mockResolvedValue(status([]));
  api.remoteStatus.mockResolvedValue(remoteStatus);
  api.remoteActivity.mockResolvedValue(activity);
  api.remoteApprovals.mockResolvedValue([]);
  const unlisten = Promise.resolve(() => {});
  api.onRemoteActivity.mockReturnValue(unlisten);
  api.onRemoteApproval.mockReturnValue(unlisten);
  api.onRemoteApprovalDone.mockReturnValue(unlisten);
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});

const inStore = (ui: React.ReactNode) => render(<AppStoreProvider>{ui}</AppStoreProvider>);

describe("RemotePane", () => {
  it("shows what each phone is allowed to do, and can change it", async () => {
    api.remoteDeviceAllow.mockResolvedValue({
      ...remoteStatus,
      devices: [{ ...phone, allow: { ...phone.allow, push: true } }],
    });
    inStore(<RemotePane />);

    const commit = await screen.findByRole("checkbox", { name: "Commit" });
    expect(commit).toBeChecked();
    const push = screen.getByRole("checkbox", { name: "Push" });
    expect(push).not.toBeChecked();

    fireEvent.click(push);

    await waitFor(() => expect(api.remoteDeviceAllow).toHaveBeenCalledWith("dabc123", "push", true));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Push" })).toBeChecked());
  });

  it("lists what the phones did, with the outcome said in words as well as colour", async () => {
    inStore(<RemotePane />);

    const log = await screen.findByLabelText("What your phones did");
    expect(log).toHaveTextContent("push");
    expect(log).toHaveTextContent("Committed 1a2b3c4");
    // Status is never colour alone.
    expect(await screen.findByLabelText("Refused")).toBeInTheDocument();
    expect(await screen.findByLabelText("Done")).toBeInTheDocument();
  });

  it("can clear the log", async () => {
    api.remoteActivityClear.mockResolvedValue(undefined);
    inStore(<RemotePane />);

    fireEvent.click(await screen.findByRole("button", { name: "Clear the log" }));

    await waitFor(() => expect(api.remoteActivityClear).toHaveBeenCalled());
  });

  it("has no accessibility violations", async () => {
    const { container } = inStore(<RemotePane />);
    await screen.findByLabelText("What your phones did");
    await expectNoAxeViolations(container);
  });
});

describe("RemoteApprovals", () => {
  const asked = {
    id: "req-1",
    device: "dabc123",
    deviceName: "Pixel",
    need: "push" as const,
    asking: "Pixel wants to push to the remote",
    repo: "acme",
    askedAt: 1_763_300_600,
  };

  it("asks on this computer, and allowing once doesn't change the setting", async () => {
    api.remoteApprovals.mockResolvedValue([asked]);
    api.remoteApprovalAnswer.mockResolvedValue(true);
    inStore(<RemoteApprovals />);

    expect(await screen.findByText("Pixel wants to push to the remote")).toBeInTheDocument();
    // It says where it came from, so a request nobody expected is obvious.
    expect(screen.getByText(/came from a phone/)).toBeInTheDocument();
    // findBy: the text is there a moment before the dialog around it is open.
    fireEvent.click(await screen.findByRole("button", { name: "Allow once" }));

    await waitFor(() => expect(api.remoteApprovalAnswer).toHaveBeenCalledWith("req-1", "once"));
  });

  it("says no when the dialog is dismissed, rather than leaving it waiting", async () => {
    api.remoteApprovals.mockResolvedValue([asked]);
    api.remoteApprovalAnswer.mockResolvedValue(true);
    inStore(<RemoteApprovals />);
    await screen.findByText("Pixel wants to push to the remote");

    fireEvent.click(await screen.findByRole("button", { name: "No" }));

    await waitFor(() => expect(api.remoteApprovalAnswer).toHaveBeenCalledWith("req-1", "refuse"));
  });

  it("shows nothing when nothing is waiting", async () => {
    inStore(<RemoteApprovals />);
    await waitFor(() => expect(api.remoteApprovals).toHaveBeenCalled());

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
