import { writerFor } from "./useLiveWatch";

let nextPid = 1;
const agent = (name: string) => ({ id: name, name, pid: nextPid++, started: 0, folder: "" });

test("a change is credited to the one agent running, to all of them, or to you", () => {
  expect(writerFor([])).toBe("You");
  expect(writerFor([agent("Claude Code")])).toBe("Claude Code");
  expect(writerFor([agent("Claude Code"), agent("OpenCode")])).toBe("Claude Code or OpenCode");
  expect(writerFor([agent("A"), agent("B"), agent("C")])).toBe("A, B or C");
});

import { agentColour, agentFor, initials } from "./useLiveWatch";

test("a file is shown with the agent working closest to it", () => {
  const root = { ...agent("Claude Code"), id: "cc", folder: "" };
  const inSrc = { ...agent("OpenCode"), id: "oc", folder: "src" };
  expect(agentFor("src/app.ts", [root, inSrc])?.name).toBe("OpenCode");
  expect(agentFor("README.md", [root, inSrc])?.name).toBe("Claude Code");
  // `srcfoo/` is not inside `src/`.
  expect(agentFor("srcfoo/x.ts", [inSrc])?.name).toBe("OpenCode"); // the only one running
  expect(agentFor("x.ts", [])).toBeNull();
  // Each agent keeps its own colour.
  expect(agentColour(root, [root, inSrc])).not.toBe(agentColour(inSrc, [root, inSrc]));
});

test("initials read like a collaborator's badge", () => {
  expect(initials("Claude Code")).toBe("CC");
  expect(initials("OpenCode")).toBe("O");
  expect(initials("GitHub Copilot CLI")).toBe("GC");
});

import type { AgentWriter } from "@/bindings/AgentWriter";
import { whoFor } from "./useLiveWatch";
import { modelLabel } from "@/features/fun/burner";

const writer = (id: string, subagent: boolean, label: string, model: string, files: [string, number][]): AgentWriter => ({
  id,
  subagent,
  session: "s1",
  label,
  agentType: subagent ? "general-purpose" : null,
  model,
  active: 0,
  finished: false,
  files: files.map(([path, at]) => ({ path, at })),
});

test("a change is credited to the subagent whose own write named the file, with its model", () => {
  const now = 1_000_000;
  const main = writer("s1", false, "Claude Code", "claude-opus-5-5", [["README.md", now - 1000]]);
  const a = writer("a1", true, "Agent A writes Python", "claude-haiku-5-5", [["py/a.py", now - 3000]]);
  const b = writer("a2", true, "Agent B writes web", "claude-sonnet-5-5", [["web/x.js", now - 2000], ["py/a.py", now - 500]]);
  const procs = [{ ...agent("Claude Code"), folder: "" }];
  // The latest write wins: B touched a.py after A did.
  expect(whoFor("py/a.py", [main, a, b], procs, now)).toMatchObject({ key: "a2", name: "Agent B writes web", model: "claude-sonnet-5-5", subagent: true });
  expect(whoFor("README.md", [main, a, b], procs, now)).toMatchObject({ name: "Claude Code", model: "claude-opus-5-5", subagent: false });
  // A write two minutes old is not news; the process list decides.
  expect(whoFor("web/x.js", [b], procs, now + 200_000)).toMatchObject({ name: "Claude Code", model: null });
  // Two subagents keep different colours.
  expect(whoFor("py/a.py", [a], [], now)?.colour).not.toBe(whoFor("web/x.js", [a, b], [], now)?.colour);
  expect(whoFor("x", [], [], now)).toBeNull();
});

test("model ids read the way people say them", () => {
  expect(modelLabel("claude-haiku-5-5")).toBe("Haiku 5.5");
  expect(modelLabel("claude-opus-4-1-20250805")).toBe("Opus 4.1");
  expect(modelLabel("claude-3-5-sonnet-20241022")).toBe("Sonnet 3.5");
  expect(modelLabel("gpt-5")).toBe("Gpt 5");
  expect(modelLabel(null)).toBeNull();
});

import { reattribute } from "./useLiveWatch";

test("a change first put down to you goes to the subagent once its record names the file", () => {
  const t = 1_000_000;
  const events = [
    { at: t, path: "web/index.html", agent: "You", model: null, adds: 5, dels: 0, tokens: 40 },
    { at: t, path: "notes.txt", agent: "You", model: null, adds: 1, dels: 0, tokens: 3 },
    { at: t - 100_000, path: "web/old.html", agent: "You", model: null, adds: 1, dels: 0, tokens: 3 },
  ];
  const web = writer("a2", true, "Writes the web page", "claude-sonnet-5-5", [["web/index.html", t + 1500], ["web/old.html", t]]);
  const out = reattribute(events, [web]);
  expect(out[0]).toMatchObject({ agent: "Writes the web page", model: "claude-sonnet-5-5" });
  // Nobody's record names it: still yours. Too far apart in time: still yours.
  expect(out[1]!.agent).toBe("You");
  expect(out[2]!.agent).toBe("You");
  // Nothing to change: the same array back, so nothing re-renders.
  expect(reattribute(events, [])).toBe(events);
});

test("a long-context model is named like any other", () => {
  expect(modelLabel("claude-opus-5-6[1m]")).toBe("Opus 5.6");
});
