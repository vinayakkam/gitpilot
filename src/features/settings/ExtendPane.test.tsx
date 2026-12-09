import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
}));
vi.mock("@/lib/api", () => ({ api }));
vi.mock("@/lib/links", () => ({ openLink: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());
vi.mock("@/store/AppStore", () => ({ useStore: () => ({ notify }) }));

const status: ExtendStatus = {
  npm: "/usr/bin/npm",
  windows: false,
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
  api.extendStatus.mockReset();
  api.extendPlan.mockReset();
  api.extendStatus.mockResolvedValue(status);
});

test("a tool that isn't installed offers to install it, and says what that means", async () => {
  render(<ExtendPane />);
  expect(await screen.findByRole("button", { name: /Install it/ })).toBeTruthy();
  expect(screen.getByText(/will install it with npm/i).textContent).toMatch(/Node\.js first/);
});

test("installing reports every step it took, with the command it ran", async () => {
  api.extendInstall.mockResolvedValue([
    { what: "Install OpenCode for your user", ran: "/usr/bin/npm install -g @opencode/cli", ok: true, output: "added 1 package" },
    { what: "Check OpenCode runs", ran: "/usr/local/bin/opencode --version", ok: true, output: "2.0.1" },
  ]);
  render(<ExtendPane />);
  fireEvent.click(await screen.findByRole("button", { name: /Install it/ }));
  await waitFor(() => expect(screen.getByText("/usr/bin/npm install -g @opencode/cli")).toBeTruthy());
  expect(api.extendInstall).toHaveBeenCalledWith("openCode");
  expect(screen.getByText("Check OpenCode runs")).toBeTruthy();
});

test("a half-finished install shows the step that failed rather than a success", async () => {
  api.extendInstall.mockResolvedValue([
    { what: "Install Node.js, which brings npm", ran: "winget install --id OpenJS.NodeJS.LTS", ok: false, output: "No package found matching input criteria." },
  ]);
  render(<ExtendPane />);
  fireEvent.click(await screen.findByRole("button", { name: /Install it/ }));
  await waitFor(() => expect(screen.getByText(/No package found/)).toBeTruthy());
});

test("shows each tool, its version and the servers it already knows", async () => {
  render(<ExtendPane />);
  expect(await screen.findByText(/Installed · 1\.2\.3/)).toBeTruthy();
  expect(screen.getByText("files")).toBeTruthy();
  expect(screen.getAllByText("OpenCode").length).toBeGreaterThan(0);
  expect(screen.getByText(/^Not installed$/)).toBeTruthy();
});

test("the read-only tools GitPilot would offer are listed", async () => {
  render(<ExtendPane />);
  expect(await screen.findByText("gitpilot.recent_commits")).toBeTruthy();
});

test("adding a server goes through the tool's own command", async () => {
  api.extendMcpAdd.mockResolvedValue({ what: "Tell Claude Code about “files”", ran: "claude mcp add-json files", ok: true, output: "Added" });
  render(<ExtendPane />);
  await screen.findByText(/Installed · 1\.2\.3/);
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "files" } });
  fireEvent.change(screen.getByLabelText("Command that starts it"), { target: { value: "npx -y fs ." } });
  fireEvent.click(screen.getByRole("button", { name: /Add it/ }));
  await waitFor(() => expect(api.extendMcpAdd).toHaveBeenCalledWith("claudeCode", { name: "files", command: "npx", args: ["-y", "fs", "."] }));
});

test("a server can be taken back out", async () => {
  api.extendMcpRemove.mockResolvedValue({ what: "Take “files” back out", ran: "claude mcp remove files", ok: true, output: "" });
  render(<ExtendPane />);
  fireEvent.click(await screen.findByRole("button", { name: /Take files out of Claude Code/ }));
  await waitFor(() => expect(api.extendMcpRemove).toHaveBeenCalledWith("claudeCode", "files"));
});

test("GitPilot can be added to a tool that has it not", async () => {
  api.extendRegisterSelf.mockResolvedValue({ what: "Tell Claude Code about “gitpilot”", ran: "claude mcp add-json gitpilot", ok: true, output: "Added" });
  render(<ExtendPane />);
  fireEvent.click(await screen.findByRole("button", { name: /Add GitPilot/ }));
  await waitFor(() => expect(api.extendRegisterSelf).toHaveBeenCalledWith("claudeCode"));
});

test("the command is shown before it is run, split into arguments", async () => {
  api.extendPlan.mockResolvedValue([
    { what: "Tell Claude Code about “files”, with its own command", where: "claude mcp add-json files", editsExisting: false },
  ]);
  render(<ExtendPane />);
  await screen.findByText(/Installed · 1\.2\.3/);
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "files" } });
  fireEvent.change(screen.getByLabelText("Command that starts it"), { target: { value: "npx -y fs ." } });
  fireEvent.click(screen.getByRole("button", { name: /Show the command/i }));
  await waitFor(() => expect(screen.getByText("claude mcp add-json files")).toBeTruthy());
  // The command is split for the backend, never handed over as one string to run through a shell.
  expect(api.extendPlan).toHaveBeenCalledWith("claudeCode", { name: "files", command: "npx", args: ["-y", "fs", "."] });
});

test("no accessibility violations", async () => {
  const { container } = render(<ExtendPane />);
  await screen.findByText(/Installed · 1\.2\.3/);
  await expectNoAxeViolations(container);
});

test("every button is there, with the plan shown beside it", async () => {
  render(<ExtendPane />);
  expect(await screen.findByRole("button", { name: /Install it/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Add GitPilot/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Add it/ })).toBeTruthy();
  expect(screen.getAllByText("What GitPilot will do").length).toBe(2);
});

test("a tool with no command for removing a server offers no bin, and says where to do it", async () => {
  const opencode = { ...status.tools[1]!, installed: true, servers: [{ name: "play", command: "npx @playwright/mcp", kind: "local", isGitpilot: false }] };
  api.extendStatus.mockResolvedValue({ ...status, tools: [status.tools[0]!, opencode] });
  render(<ExtendPane />);
  expect(await screen.findByText("play")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Take play out of OpenCode/ })).toBeNull();
  expect(screen.getByText(/has no command for taking a server out/)).toBeTruthy();
  // Claude Code has one, so its server keeps its bin.
  expect(screen.getByRole("button", { name: /Take files out of Claude Code/ })).toBeTruthy();
});
