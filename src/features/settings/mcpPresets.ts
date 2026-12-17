import type { KeyValue } from "@/bindings/KeyValue";
import type { NewMcpServer } from "@/bindings/NewMcpServer";

/** Something only the user knows, asked for by name: a folder, a token, a setting. */
export type PresetInput = {
  key: string;
  /** `path` gets a folder picker; `secret` a hidden field, and is masked in every command shown. */
  kind: "text" | "path" | "secret";
  label: string;
  placeholder?: string;
};

type PresetBase = { id: string; label: string; about: string; inputs: PresetInput[] };

/**
 * A server a beginner is likely to want. `{key}` in an argument, a variable or a header is
 * replaced by the input of that key before anything reaches the backend.
 */
export type Preset = PresetBase &
  ({ kind: "stdio"; command: string; args: string[]; env?: Record<string, string> } | { kind: "remote"; url: string; headers?: Record<string, string> });

/** Package names checked with `npm view` (2026-12-10); GitHub's address from its own MCP docs. */
export const PRESETS: Preset[] = [
  {
    id: "filesystem",
    label: "Files in a folder",
    about: "Read and write files inside one folder you choose.",
    kind: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-filesystem", "{folder}"],
    inputs: [{ key: "folder", kind: "path", label: "The folder it may use" }],
  },
  {
    id: "context7",
    label: "Library docs (Context7)",
    about: "Up-to-date documentation for libraries and frameworks.",
    kind: "stdio",
    command: "npx",
    args: ["-y", "@upstash/context7-mcp"],
    inputs: [],
  },
  {
    id: "playwright",
    label: "A web browser (Playwright)",
    about: "Open pages, click and read them.",
    kind: "stdio",
    command: "npx",
    args: ["-y", "@playwright/mcp@latest"],
    inputs: [],
  },
  {
    id: "memory",
    label: "Memory",
    about: "Notes the agent keeps between conversations.",
    kind: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-memory"],
    inputs: [],
  },
  {
    id: "sequential-thinking",
    label: "Step-by-step thinking",
    about: "Helps the agent work through a problem in steps.",
    kind: "stdio",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-sequential-thinking"],
    inputs: [],
  },
  {
    id: "github",
    label: "GitHub",
    about: "Issues, pull requests and code on GitHub, through GitHub's own server.",
    kind: "remote",
    url: "https://api.githubcopilot.com/mcp/",
    headers: { Authorization: "Bearer {token}" },
    inputs: [{ key: "token", kind: "secret", label: "A GitHub personal access token", placeholder: "github_pat_…" }],
  },
];

const fill = (text: string, values: Record<string, string>) => text.replace(/\{([a-z][a-z0-9_]*)\}/gi, (whole, key: string) => values[key] ?? whole);

const pairs = (rec: Record<string, string> | undefined, values: Record<string, string>): KeyValue[] =>
  Object.entries(rec ?? {}).map(([key, value]) => ({ key, value: fill(value, values) }));

/**
 * The server a preset describes, with the user's answers put in. `missing` names the inputs
 * still empty: nothing is sent until it is.
 */
export function fillPreset(preset: Preset, raw: Record<string, string>, name = preset.id): { server: NewMcpServer; missing: string[] } {
  const values: Record<string, string> = {};
  for (const i of preset.inputs) values[i.key] = (raw[i.key] ?? "").trim();
  const missing = preset.inputs.filter((i) => values[i.key] === "").map((i) => i.label);
  const secrets = preset.inputs.filter((i) => i.kind === "secret" && values[i.key] !== "").map((i) => values[i.key]!);
  const transport: NewMcpServer["transport"] =
    preset.kind === "stdio"
      ? { kind: "stdio", command: preset.command, args: preset.args.map((a) => fill(a, values)), env: pairs(preset.env, values) }
      : { kind: "remote", url: fill(preset.url, values), headers: pairs(preset.headers, values) };
  return { server: { name, transport, secrets }, missing };
}

/** A name=value row in the custom form, which can be marked secret. */
export type Pair = { key: string; value: string; secret: boolean };

/** The custom form, as the backend wants it: empty rows dropped, secrets listed. */
export function customServer(
  name: string,
  kind: "stdio" | "remote",
  fields: { command: string; args: string[]; url: string; pairs: Pair[] },
): NewMcpServer {
  const used = fields.pairs.filter((p) => p.key.trim() !== "");
  const kv = used.map((p) => ({ key: p.key.trim(), value: p.value }));
  const secrets = used.filter((p) => p.secret && p.value !== "").map((p) => p.value);
  return {
    name: name.trim(),
    transport:
      kind === "stdio"
        ? { kind: "stdio", command: fields.command.trim(), args: fields.args.map((a) => a.trim()).filter(Boolean), env: kv }
        : { kind: "remote", url: fields.url.trim(), headers: kv },
    secrets,
  };
}
