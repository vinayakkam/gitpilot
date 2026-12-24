import type { BurnerStep } from "@/bindings/BurnerStep";
import { read } from "./read";

const around = {
  files: ["src/parser.ts", "src/lib/parser.test.ts", "README.md", "docs/guide.md", "api/index.ts", "web/index.ts"],
  branches: ["main", "feature/login", "feature/logout"],
};
const steps = (said: string): BurnerStep[] => {
  const r = read(said, around);
  if (r.kind !== "steps") throw new Error(`“${said}” read as ${JSON.stringify(r)}`);
  return r.steps;
};
const kinds = (said: string) => steps(said).map((s) => s.kind);
const say = (said: string) => {
  const r = read(said, around);
  return r.kind === "say" ? r.say : `not refused: ${JSON.stringify(r)}`;
};

describe("reading an instruction", () => {
  it.each([
    ["stage everything", ["stageAll"]],
    ["Please stage all my changes.", ["stageAll"]],
    ["unstage everything", ["unstageAll"]],
    ["fetch and then pull", ["fetch", "pull"]],
    ["get the latest changes", ["pull"]],
    ["commit everything and push", ["stageAll", "commit", "push"]],
    ["write me a commit message, then commit it", ["suggestMessage", "commit"]],
    ["open history", ["open"]],
    ["go to the branches page", ["open"]],
    ["replay the last commit", ["replay"]],
    ["watch the agent", ["watch"]],
    ["push it to github please", ["push"]],
  ])("%s", (said, want) => expect(kinds(said)).toEqual(want));

  it("keeps a message whole, quoted or not", () => {
    expect(steps('stage everything, commit with message "Fix login, then push harder" and push')).toEqual([
      { kind: "stageAll" },
      { kind: "message", text: "Fix login, then push harder" },
      { kind: "commit" },
      { kind: "push" },
    ]);
    expect(steps("commit saying fix login and logout, then push")).toEqual([{ kind: "message", text: "Fix login and logout" }, { kind: "commit" }, { kind: "push" }]);
    expect(steps("commit with message fix: handle tabs")[0]).toEqual({ kind: "message", text: "fix: handle tabs" });
    // A message may talk about things Token burner won't do.
    expect(steps("commit with message Remove the old parser")[0]).toEqual({ kind: "message", text: "Remove the old parser" });
  });

  it("finds files and branches as people say them", () => {
    expect(steps("stage the readme".replace("the ", ""))).toEqual([{ kind: "stageFile", path: "README.md" }]);
    expect(steps("show me guide dot md")).toEqual([{ kind: "showFile", path: "docs/guide.md" }]);
    expect(steps("switch to branch feature login")).toEqual([{ kind: "switchBranch", name: "feature/login" }]);
    expect(steps("create a new branch called fix the header")).toEqual([{ kind: "newBranch", name: "fix-the-header" }]);
    expect(steps("find commits about the parser")).toEqual([{ kind: "findCommits", query: "the parser" }]);
  });

  it("asks which one rather than guessing", () => {
    expect(say("stage index.ts")).toMatch(/Which one: api\/index.ts, web\/index.ts/);
    expect(say("stage nothing.txt")).toMatch(/no changed file called/);
    expect(say("switch to branch nope")).toMatch(/no local branch/);
  });

  it.each(["discard everything", "delete the branch main", "force push", "push with force", "reset to the last commit", "undo that", "stage everything and then delete README.md", "rebase onto main"])(
    "won't: %s",
    (said) => expect(say(said)).toMatch(/^Token burner doesn't/),
  );

  it("does all of it or none of it", () => {
    expect(read("stage everything and make me a sandwich", around).kind).toBe("unknown");
    expect(read("explain what this repository does", around).kind).toBe("unknown");
    expect(read("don't push", around).kind).not.toBe("steps");
    expect(read("never commit this", around).kind).not.toBe("steps");
    expect(read("push nothing", around).kind).not.toBe("steps");
    expect(read("", around).kind).toBe("unknown");
  });

  it("hears corrections and additions", () => {
    expect(read("stop", around)).toEqual({ kind: "control", do: "stop" });
    expect(read("Wait.", around)).toEqual({ kind: "control", do: "pause" });
    expect(read("go ahead", around)).toEqual({ kind: "control", do: "yes" });
    expect(read("no, stage README.md", around)).toMatchObject({ kind: "steps", after: false });
    expect(read("then push", around)).toMatchObject({ kind: "steps", after: true });
  });
});
