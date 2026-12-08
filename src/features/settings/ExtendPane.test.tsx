import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ExtendStatus } from "@/bindings/ExtendStatus";
import { expectNoAxeViolations } from "@/test/axe";
import { ExtendPane } from "./ExtendPane";

const api = vi.hoisted(() => ({ extendStatus: vi.fn(), extendPlan: vi.fn() }));
vi.mock("@/lib/api", () => ({ api }));
vi.mock("@/lib/links", () => ({ openLink: vi.fn() }));

const status: ExtendStatus = {
  npm: "/usr/bin/npm",
  serverName: "gitpilot",
  arrivesIn: "0.8.5",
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
      plan: [{ what: "Install OpenCode for your user, with npm", where: "npm install -g @opencode/cli", editsExisting: false }],
    },
  ],
};

beforeEach(() => {
  api.extendStatus.mockReset();
  api.extendPlan.mockReset();
  api.extendStatus.mockResolvedValue(status);
});

test("says plainly that nothing is installed yet, and which release does it", async () => {
  render(<ExtendPane />);
  expect(await screen.findByText(/Arriving in 0\.8\.5/)).toBeTruthy();
  expect(screen.getByText(/this page changes/i).textContent).toMatch(/nothing/i);
});

test("shows each tool, its version and the servers it already knows", async () => {
  render(<ExtendPane />);
  expect(await screen.findByText(/Installed · 1\.2\.3/)).toBeTruthy();
  expect(screen.getByText("files")).toBeTruthy();
  expect(screen.getAllByText("OpenCode").length).toBeGreaterThan(0);
  expect(screen.getByText(/Not installed yet/)).toBeTruthy();
});

test("the read-only tools GitPilot would offer are listed", async () => {
  render(<ExtendPane />);
  expect(await screen.findByText("gitpilot.recent_commits")).toBeTruthy();
});

test("asking for a server shows the command it would run, and runs nothing", async () => {
  api.extendPlan.mockResolvedValue([
    { what: "Tell Claude Code about “files”, with its own command", where: "claude mcp add-json files", editsExisting: false },
  ]);
  render(<ExtendPane />);
  await screen.findByText(/Installed · 1\.2\.3/);
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "files" } });
  fireEvent.change(screen.getByLabelText("Command that starts it"), { target: { value: "npx -y fs ." } });
  fireEvent.click(screen.getByRole("button", { name: /show what it would do/i }));
  await waitFor(() => expect(screen.getByText("claude mcp add-json files")).toBeTruthy());
  // The command is split for the backend, never handed over as one string to run through a shell.
  expect(api.extendPlan).toHaveBeenCalledWith("claudeCode", { name: "files", command: "npx", args: ["-y", "fs", "."] });
});

test("no accessibility violations", async () => {
  const { container } = render(<ExtendPane />);
  await screen.findByText(/Installed · 1\.2\.3/);
  await expectNoAxeViolations(container);
});
