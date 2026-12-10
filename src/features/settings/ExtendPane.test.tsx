import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ExtendStatus } from "@/bindings/ExtendStatus";
import { expectNoAxeViolations } from "@/test/axe";
import { ExtendPane } from "./ExtendPane";

const api = vi.hoisted(() => ({
  extendStatus: vi.fn(),
  extendPlan: vi.fn(),
  extendInstall: vi.fn(),
  extendMcpAdd: vi.fn(),
  extendMcpRemove: vi.fn(),
  extendRegisterSelf: vi.fn(),
  extendCheckSelf: vi.fn(),
  claudeAuthStatus: vi.fn(),
  claudeLogin: vi.fn(),
}));
const writeText = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText }));
vi.mock("@/lib/api", () => ({ api }));
vi.mock("@/lib/links", () => ({ openLink: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/store/AppStore", () => ({ useStore: () => ({ notify }) }));

const status: ExtendStatus = {
  npm: "/usr/bin/npm",
  windows: false,
  nodeHint: null,
  serverName: "gitpilot",
  mcpTools: [{ what: "The last commits on a branch.", where: "gitpilot.recent_commits", editsExisting: false }],
  tools: [
    {
      tool: "claudeCode",
      label: "Claude Code",
      installed: true,
      path: "/usr/local/bin/claude",
      version: "1.2.3",
      installWith: "npm install -g @anthropic-ai/claude-code@latest",
      docs: "https://code.claude.com/docs/en/setup",
      config: "/home/ada/.claude.json",
      configExists: true,
      servers: [{ name: "files", command: "npx -y fs .", kind: "stdio", isGitpilot: false }],
      hasGitpilot: false,
      canRemove: true,
      plan: [{ what: "Offer GitPilot to Claude Code as an MCP server", where: "claude mcp add-json gitpilot", editsExisting: false }],
    },
    {
      tool: "openCode",
      label: "OpenCode",
      installed: false,
      path: null,
      version: null,
      installWith: "npm install -g @opencode/cli",
      docs: "https://opencode.ai/docs",
      config: "/home/ada/.config/opencode/opencode.json",
      configExists: false,
      servers: [],
      hasGitpilot: false,
      canRemove: false,
      plan: [{ what: "Install OpenCode for your user, with npm", where: "npm install -g @opencode/cli", editsExisting: false }],
    },
  ],
};

beforeEach(() => {
  for (const f of Object.values(api)) f.mockReset();
  api.extendStatus.mockResolvedValue(status);
  api.claudeAuthStatus.mockResolvedValue({ checked: true, loggedIn: true, method: "claude.ai", detail: null });
  api.extendCheckSelf.mockResolvedValue({ what: "Check that GitPilot answers a coding agent", ran: "/usr/bin/gitpilot mcp", ok: true, output: "It answered, and can see your 3 repositories." });
});

/** Opens Advanced, where the servers, Add a server and GitPilot's own tools live. */
const openAdvanced = async () => fireEvent.click(await screen.findByText("Advanced"));

test("a tool that isn't installed is one button away from working, and says how it will install", async () => {
  render(<ExtendPane />);
  const card = (await screen.findByRole("list", { name: "Setting up OpenCode" })).parentElement!;
  expect(within(card).getByRole("button", { name: /Set it up for me/ })).toBeTruthy();
  expect(within(card).getByText(/For your user only, with npm/)).toBeTruthy();
  expect(within(card).getByText(/Not set up/)).toBeTruthy();
});

test("set it up for me installs, connects GitPilot and checks it answers, in that order", async () => {
  const order: string[] = [];
  api.extendInstall.mockImplementation(async () => {
    order.push("install");
    return [{ what: "Install OpenCode for your user", ran: "/usr/bin/npm install -g @opencode/cli", ok: true, output: "added 1 package" }];
  });
  api.extendRegisterSelf.mockImplementation(async () => {
    order.push("add");
    return { what: "Tell OpenCode about “gitpilot”", ran: "opencode mcp add gitpilot", ok: true, output: "" };
  });
  api.extendCheckSelf.mockImplementation(async () => {
    order.push("check");
    return { what: "Check that GitPilot answers a coding agent", ran: "/usr/bin/gitpilot mcp", ok: true, output: "It answered, and can see your 3 repositories." };
  });
  render(<ExtendPane />);
  fireEvent.click(await screen.findByRole("button", { name: /Set it up for me/ }));
  expect((await screen.findAllByText(/can see your 3 repositories/)).length).toBeGreaterThan(0);
  expect(order).toEqual(["install", "add", "check"]);
  expect(api.extendInstall).toHaveBeenCalledWith("openCode");
  expect(api.extendRegisterSelf).toHaveBeenCalledWith("openCode");
  // The commands are still there, folded away.
  expect(screen.getByText("Show what ran")).toBeTruthy();
  expect(screen.getByText("/usr/bin/npm install -g @opencode/cli")).toBeTruthy();
  expect(notify).toHaveBeenCalledWith(expect.objectContaining({ tone: "success", title: "OpenCode is connected to GitPilot" }));
});

test("a half-finished install stops there, marks the step and opens what ran", async () => {
  api.extendInstall.mockResolvedValue([
    { what: "Install Node.js, which brings npm", ran: "winget install --id OpenJS.NodeJS.LTS", ok: false, output: "No package found matching input criteria." },
  ]);
  render(<ExtendPane />);
  fireEvent.click(await screen.findByRole("button", { name: /Set it up for me/ }));
  await waitFor(() => expect(screen.getByText(/No package found/)).toBeTruthy());
  expect(api.extendRegisterSelf).not.toHaveBeenCalled();
  expect(api.extendCheckSelf).not.toHaveBeenCalled();
  expect(screen.getByText(/: Didn't work/)).toBeTruthy();
  expect(screen.getByText("Show what ran").closest("details")!.open).toBe(true);
});

test("an installed tool without GitPilot only needs connecting", async () => {
  api.extendRegisterSelf.mockResolvedValue({ what: "Tell Claude Code about “gitpilot”", ran: "claude mcp add-json gitpilot", ok: true, output: "Added" });
  render(<ExtendPane />);
  const card = (await screen.findByRole("list", { name: "Setting up Claude Code" })).parentElement!;
  expect(within(card).getByText(/Installed, version 1\.2\.3/)).toBeTruthy();
  fireEvent.click(within(card).getByRole("button", { name: /Finish setting up/ }));
  await waitFor(() => expect(api.extendRegisterSelf).toHaveBeenCalledWith("claudeCode"));
  expect(api.extendInstall).not.toHaveBeenCalled();
  await waitFor(() => expect(api.extendCheckSelf).toHaveBeenCalled());
});

test("Claude Code that isn't signed in offers to sign in", async () => {
  api.claudeAuthStatus.mockResolvedValue({ checked: true, loggedIn: false, method: null, detail: null });
  api.claudeLogin.mockResolvedValue(undefined);
  render(<ExtendPane />);
  const signIn = await screen.findByRole("button", { name: "Sign in" });
  expect(screen.getByText(/: Needs you/)).toBeTruthy();
  fireEvent.click(signIn);
  await waitFor(() => expect(api.claudeLogin).toHaveBeenCalled());
  expect(await screen.findByRole("button", { name: /Check again/ })).toBeTruthy();
});

test("a tool that is all set up can be checked again on its own", async () => {
  const ready = { ...status.tools[0]!, hasGitpilot: true };
  api.extendStatus.mockResolvedValue({ ...status, tools: [ready, status.tools[1]!] });
  render(<ExtendPane />);
  fireEvent.click(await screen.findByRole("button", { name: /Check it works/ }));
  expect((await screen.findAllByText(/can see your 3 repositories/)).length).toBeGreaterThan(0);
  expect(api.extendRegisterSelf).not.toHaveBeenCalled();
  expect(await screen.findByText("Ready")).toBeTruthy();
});

test("Linux without Node says the one command for this distribution, and copies it", async () => {
  api.extendStatus.mockResolvedValue({
    ...status,
    npm: null,
    nodeHint: { distro: "CachyOS Linux", command: "sudo pacman -S --needed nodejs npm" },
    tools: [{ ...status.tools[0]!, installed: false, version: null, path: null }, status.tools[1]!],
  });
  writeText.mockResolvedValue(undefined);
  render(<ExtendPane />);
  expect(await screen.findByText("sudo pacman -S --needed nodejs npm")).toBeTruthy();
  expect(screen.getByText(/on CachyOS Linux/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Copy" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith("sudo pacman -S --needed nodejs npm"));
  // Nothing to set up until Node is there: GitPilot doesn't run sudo.
  for (const b of screen.getAllByRole("button", { name: /Set it up for me/ })) expect((b as HTMLButtonElement).disabled).toBe(true);
  const calls = api.extendStatus.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: /Check again/ }));
  await waitFor(() => expect(api.extendStatus.mock.calls.length).toBeGreaterThan(calls));
});

test("Advanced lists the servers each tool already knows", async () => {
  render(<ExtendPane />);
  await openAdvanced();
  expect(screen.getByText("files")).toBeTruthy();
  expect(screen.getByText("gitpilot.recent_commits")).toBeTruthy();
});

test("adding a server goes through the tool's own command", async () => {
  api.extendMcpAdd.mockResolvedValue({ what: "Tell Claude Code about “files”", ran: "claude mcp add-json files", ok: true, output: "Added" });
  render(<ExtendPane />);
  await openAdvanced();
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "files" } });
  fireEvent.change(screen.getByLabelText("Command that starts it"), { target: { value: "npx -y fs ." } });
  fireEvent.click(screen.getByRole("button", { name: /Add it/ }));
  await waitFor(() => expect(api.extendMcpAdd).toHaveBeenCalledWith("claudeCode", { name: "files", command: "npx", args: ["-y", "fs", "."] }));
});

test("a server can be taken back out", async () => {
  api.extendMcpRemove.mockResolvedValue({ what: "Take “files” back out", ran: "claude mcp remove files", ok: true, output: "" });
  render(<ExtendPane />);
  await openAdvanced();
  fireEvent.click(screen.getByRole("button", { name: /Take files out of Claude Code/ }));
  await waitFor(() => expect(api.extendMcpRemove).toHaveBeenCalledWith("claudeCode", "files"));
});

test("the command is shown before it is run, split into arguments", async () => {
  api.extendPlan.mockResolvedValue([
    { what: "Tell Claude Code about “files”, with its own command", where: "claude mcp add-json files", editsExisting: false },
  ]);
  render(<ExtendPane />);
  await openAdvanced();
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "files" } });
  fireEvent.change(screen.getByLabelText("Command that starts it"), { target: { value: "npx -y fs ." } });
  fireEvent.click(screen.getByRole("button", { name: /Show the command/i }));
  await waitFor(() => expect(screen.getByText("claude mcp add-json files")).toBeTruthy());
  // The command is split for the backend, never handed over as one string to run through a shell.
  expect(api.extendPlan).toHaveBeenCalledWith("claudeCode", { name: "files", command: "npx", args: ["-y", "fs", "."] });
});

test("no accessibility violations", async () => {
  const { container } = render(<ExtendPane />);
  await screen.findByRole("list", { name: "Setting up Claude Code" });
  await openAdvanced();
  await expectNoAxeViolations(container);
});

test("a tool with no command for removing a server offers no bin, and says where to do it", async () => {
  const opencode = { ...status.tools[1]!, installed: true, servers: [{ name: "play", command: "npx @playwright/mcp", kind: "local", isGitpilot: false }] };
  api.extendStatus.mockResolvedValue({ ...status, tools: [status.tools[0]!, opencode] });
  render(<ExtendPane />);
  await openAdvanced();
  expect(screen.getByText("play")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Take play out of OpenCode/ })).toBeNull();
  expect(screen.getByText(/has no command for taking a server out/)).toBeTruthy();
  // Claude Code has one, so its server keeps its bin.
  expect(screen.getByRole("button", { name: /Take files out of Claude Code/ })).toBeTruthy();
});
