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
