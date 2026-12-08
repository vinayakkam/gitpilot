import { fireEvent, render, screen } from "@testing-library/react";
import { AppStoreProvider } from "@/store/AppStore";
import { repo, settings, status } from "@/test/fixtures";
import { RepoActionsProvider } from "@/features/onboarding/RepoActions";
import { SECTIONS, Sidebar, arrangeSections } from "./Sidebar";

const api = vi.hoisted(() => ({ settingsGet: vi.fn(), repoList: vi.fn(), appInfo: vi.fn(), repoOpen: vi.fn(), status: vi.fn() }));
vi.mock("@/lib/api", () => ({ api, onProgress: () => Promise.resolve(() => {}) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@/features/updates/UpdateNotice", () => ({ UpdateNotice: () => null }));

const media = (narrow: boolean) => (q: string) => ({ matches: q.includes("max-width") ? narrow : false, addEventListener: vi.fn(), removeEventListener: vi.fn() });

beforeEach(() => {
  Object.values(api).forEach((f) => f.mockReset());
  api.settingsGet.mockResolvedValue(settings);
  api.repoList.mockResolvedValue([repo]);
  api.appInfo.mockResolvedValue({ version: "0.5.0", os: "linux", gitPath: "git", gitVersion: "2.43.0", gitError: null, globalIdentity: null, dataDir: "/d" });
  api.repoOpen.mockResolvedValue(repo);
  api.status.mockResolvedValue(status([]));
  localStorage.clear();
});

describe("Sidebar", () => {
  it("collapses by itself in a narrow window and can be expanded", async () => {
    window.matchMedia = vi.fn().mockImplementation(media(true));
    render(<AppStoreProvider><RepoActionsProvider><Sidebar /></RepoActionsProvider></AppStoreProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Expand sidebar" }));
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeInTheDocument();
    expect(localStorage.getItem("gp.sidebar")).toBeNull();
  });

  it("draws the sidebar the way Appearance says to", async () => {
    window.matchMedia = vi.fn().mockImplementation(media(false));
    api.settingsGet.mockResolvedValue({
      ...settings,
      sidebar: { order: [], hidden: ["graph"], showGroups: false, showCounts: true },
    });
    render(<AppStoreProvider><RepoActionsProvider><Sidebar /></RepoActionsProvider></AppStoreProvider>);

    expect(await screen.findByRole("button", { name: /Changes/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Graph/ })).not.toBeInTheDocument();
    // The group headings are off, so "Workspace" is nowhere to be seen.
    expect(screen.queryByText("Workspace")).not.toBeInTheDocument();
  });

  it("stays open in a wide window", async () => {
    window.matchMedia = vi.fn().mockImplementation(media(false));
    render(<AppStoreProvider><RepoActionsProvider><Sidebar /></RepoActionsProvider></AppStoreProvider>);
    expect(await screen.findByRole("button", { name: "Collapse sidebar" })).toBeInTheDocument();
  });
});

describe("arrangeSections", () => {
  const ids = (list: typeof SECTIONS) => list.map((s) => s.id);

  it("keeps the default order when nothing has been arranged", () => {
    expect(ids(arrangeSections(null))).toEqual(ids(SECTIONS));
    expect(ids(arrangeSections({ order: [], hidden: [] }))).toEqual(ids(SECTIONS));
  });

  it("puts the arranged ones where the user put them", () => {
    const out = ids(arrangeSections({ order: ["graph", "changes"], hidden: [] }));
    expect(out.indexOf("graph")).toBeLessThan(out.indexOf("changes"));
    // Nothing is lost on the way.
    expect(out.length).toBe(SECTIONS.length);
  });

  it("leaves a section nobody arranged in its default place", () => {
    // Only two are arranged; "assistant" was never mentioned and must not be flung to the end
    // of a list it did not belong at the end of.
    const out = ids(arrangeSections({ order: ["history", "overview"], hidden: [] }));
    expect(out).toContain("assistant");
    expect(out.indexOf("assistant")).toBeGreaterThan(out.indexOf("branches"));
  });

  it("leaves out what the user hid", () => {
    const out = ids(arrangeSections({ order: [], hidden: ["graph", "pulls"] }));
    expect(out).not.toContain("graph");
    expect(out).not.toContain("pulls");
    expect(out).toContain("changes");
  });

  it("still shows the section you are looking at, even if it is hidden", () => {
    // Hiding the page you are on must not leave you with no way back to it.
    const out = ids(arrangeSections({ order: [], hidden: ["graph"] }, "graph"));
    expect(out).toContain("graph");
  });
});
