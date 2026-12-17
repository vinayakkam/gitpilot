import { customServer, fillPreset, PRESETS } from "./mcpPresets";

const preset = (id: string) => PRESETS.find((p) => p.id === id)!;

test("a preset's placeholders are filled from its named inputs", () => {
  const { server, missing } = fillPreset(preset("filesystem"), { folder: "  /home/ada/My code " });
  expect(missing).toEqual([]);
  expect(server).toEqual({
    name: "filesystem",
    transport: { kind: "stdio", command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "/home/ada/My code"], env: [] },
    secrets: [],
  });
});

test("an input left empty is named, so nothing is sent half-filled", () => {
  expect(fillPreset(preset("filesystem"), {}).missing).toEqual(["The folder it may use"]);
  expect(fillPreset(preset("memory"), {}).missing).toEqual([]);
});

test("a secret input fills a header and is listed for masking", () => {
  const { server } = fillPreset(preset("github"), { token: "github_pat_123" });
  expect(server.transport).toEqual({
    kind: "remote",
    url: "https://api.githubcopilot.com/mcp/",
    headers: [{ key: "Authorization", value: "Bearer github_pat_123" }],
  });
  expect(server.secrets).toEqual(["github_pat_123"]);
});

test("braces that aren't an input are left alone", () => {
  const { server } = fillPreset(
    { id: "x", label: "x", about: "x", kind: "stdio", command: "run", args: ["{folder}", "{notmine}", "{"], inputs: [{ key: "folder", kind: "path", label: "F" }] },
    { folder: "/a", notmine: "nope" },
  );
  expect(server.transport.kind === "stdio" && server.transport.args).toEqual(["/a", "{notmine}", "{"]);
});

test("the custom form drops empty rows and lists its secrets", () => {
  const s = customServer(" api ", "stdio", {
    command: " uvx ",
    args: ["server", "  ", "--flag"],
    url: "",
    pairs: [
      { key: "TOKEN", value: "abc", secret: true },
      { key: "", value: "ignored", secret: true },
      { key: "MODE", value: "fast", secret: false },
    ],
  });
  expect(s).toEqual({
    name: "api",
    transport: { kind: "stdio", command: "uvx", args: ["server", "--flag"], env: [{ key: "TOKEN", value: "abc" }, { key: "MODE", value: "fast" }] },
    secrets: ["abc"],
  });
});

test("every preset has a boring name the backend will accept", () => {
  for (const p of PRESETS) expect(p.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
});
