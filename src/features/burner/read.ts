import type { BurnerPlace } from "@/bindings/BurnerPlace";
import type { BurnerStep } from "@/bindings/BurnerStep";
import { branchNameProblem } from "@/features/branches/NewBranchDialog";

/** What the words can refer to right now. */
export interface Around {
  /** Changed files, by path. */
  files: string[];
  /** Local branches. */
  branches: string[];
}

export type Reading =
  | { kind: "steps"; steps: BurnerStep[]; /** "also…", "then…": after what is already under way. */ after: boolean }
  | { kind: "control"; do: "stop" | "pause" | "resume" | "yes" }
  /** Understood, and the answer is no (or "which one?"). */
  | { kind: "say"; say: string }
  /** Not something these rules can read; the AI may, when it is set up. */
  | { kind: "unknown" };

/** Things Token burner won't do for anyone, however they are asked for. */
const REFUSED: [RegExp, string][] = [
  [/\bforce[- ]?push|\bpush\b.*\bforce\b/, "Token burner doesn't force-push. If you really need to, do it yourself in Remotes."],
  [/\b(discard|throw away|revert|undo|reset|roll ?back)\b/, "Token burner doesn't undo or discard work. Do that one yourself, so you see exactly what goes."],
  [/\b(delete|remove|erase|wipe|drop|trash)\b/, "Token burner doesn't delete anything. Do that one yourself, so you see exactly what goes."],
  [/\b(rebase|squash|amend|rewrite)\b/, "Token burner doesn't rewrite history. History has tools for that, with backups."],
];

const PLACES: Record<string, BurnerPlace> = {
  overview: "overview",
  changes: "changes",
  "changed files": "changes",
  history: "history",
  log: "history",
  commits: "history",
  files: "files",
  explorer: "files",
  branches: "branches",
  remotes: "remotes",
  "pull requests": "pulls",
  prs: "pulls",
  assistant: "assistant",
  settings: "settings",
  preferences: "settings",
};

const ALL = /^(?:all|everything|all (?:the |my |of (?:the|my) )?(?:changes|files)|(?:the |my )?changes|(?:all of )?(?:it|them)(?: all)?)$/;

type Clause = { steps: BurnerStep[] } | { say: string } | null;

const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** The one thing a name means: exactly, then loosely (as spoken), then as part of a longer name. */
export function pick(name: string, from: string[], short: (s: string) => string = (s) => s): string | string[] {
  const n = name.trim();
  const exact = from.filter((f) => f === n);
  if (exact.length === 1) return exact[0]!;
  const spoken = plain(n.replace(/\bdot\b/g, ".").replace(/\b(slash|dash)\b/g, " "));
  if (!spoken) return [];
  const stem = (f: string) => short(f).replace(/\.[^.]+$/, "");
  for (const test of [
    (f: string) => plain(short(f)) === spoken || plain(f) === spoken,
    (f: string) => plain(stem(f)) === spoken,
    (f: string) => plain(f).includes(spoken),
  ]) {
    const hit = from.filter(test);
    if (hit.length === 1) return hit[0]!;
    if (hit.length > 1) return hit;
  }
  return [];
}

const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);

function which(name: string, found: string | string[], what: string): { say: string } | { one: string } {
  if (typeof found === "string") return { one: found };
  if (found.length === 0) return { say: `There's no ${what} called “${name}”.` };
  const shown = found.slice(0, 3).join(", ");
  return { say: `Which one: ${shown}${found.length > 3 ? `, or ${found.length - 3} more` : ""}?` };
}

/** One clause, whole: words left over mean it wasn't understood. `raw` keeps the case. */
function clause(raw: string, around: Around): Clause {
  const text = raw
    .trim()
    .replace(/^(?:(?:please|can you|could you|now|just|go ahead and|and|then|let's|i want to|i'd like to)\s+)+/i, "")
    .replace(/(?:\s+(?:please|for me|now|thanks|thank you))+$/i, "")
    .replace(/[.!?]+$/, "")
    .trim();
  const t = text.toLowerCase();

  for (const [re, say] of REFUSED) if (re.test(t) && !/^(?:find|search|commit|message|type|write)\b/.test(t)) return { say };

  if (/^(?:fetch|check (?:for|the remote for) (?:new commits|updates))(?: (?:from )?(?:the )?(?:remotes?|origin|all remotes))?$/.test(t)) return { steps: [{ kind: "fetch" }] };
  if (/^(?:pull|get the latest(?: changes| commits)?)(?: (?:it|(?:the )?latest(?: changes| commits)?|(?:the |my )?changes))?(?: from (?:the )?(?:remote|origin|github))?$/.test(t)) return { steps: [{ kind: "pull" }] };
  if (/^(?:push|publish)(?: (?:it|them|that|(?:this|the|my) (?:branch|commits?|changes)|(?:my )?(?:commits|changes)))?(?: (?:to|up to) (?:the )?(?:remote|origin|github))?$/.test(t)) return { steps: [{ kind: "push" }] };

  let m = t.match(/^unstage (.+)$/);
  if (m) {
    if (ALL.test(m[1]!)) return { steps: [{ kind: "unstageAll" }] };
    const name = text.slice(text.length - m[1]!.length);
    const w = which(name, pick(name, around.files, base), "changed file");
    return "say" in w ? w : { steps: [{ kind: "unstageFile", path: w.one }] };
  }
  if ((m = t.match(/^(?:stage|add) (.+)$/))) {
    if (ALL.test(m[1]!)) return { steps: [{ kind: "stageAll" }] };
    const name = text.slice(text.length - m[1]!.length);
    const w = which(name, pick(name, around.files, base), "changed file");
    return "say" in w ? w : { steps: [{ kind: "stageFile", path: w.one }] };
  }

  if (/^(?:write|suggest|generate|come up with|make up) (?:me )?(?:a |the )?(?:good )?(?:commit )?message(?: (?:with|using) ai)?$/.test(t)) return { steps: [{ kind: "suggestMessage" }] };
  if (/^(?:commit|save)(?: (?:it|them|that|this|everything|all(?: of it)?|(?:all )?(?:the |my )?(?:staged )?(?:changes|files)))?(?: to (?:this|the) branch)?$/.test(t)) {
    return { steps: /everything|\ball\b/.test(t) ? [{ kind: "stageAll" }, { kind: "commit" }] : [{ kind: "commit" }] };
  }
  if ((m = text.match(/^commit(?: (it|them|that|this|everything|all|(?:the |my )?changes))?,? (?:with (?:the |a )?(?:commit )?message|with|saying|called|as|message|-m)[:,]? (.+)$/i))) {
    const steps: BurnerStep[] = /everything|all/i.test(m[1] ?? "") ? [{ kind: "stageAll" }] : [];
    return { steps: [...steps, { kind: "message", text: tidy(m[2]!) }, { kind: "commit" }] };
  }
  if ((m = text.match(/^(?:type|write|set|use)(?: the| a)?(?: commit)? message(?: to| as)?[:,]? (.+)$/i))) return { steps: [{ kind: "message", text: tidy(m[1]!) }] };

  if ((m = text.match(/^(?:create|make|start|new)(?: (?:and switch to|me))?(?: a| the)?(?: new)? branch(?: (?:called|named|for))?[:,]? (.+)$/i)) || (m = text.match(/^branch off (?:as|to|into) (.+)$/i))) {
    const name = unquote(m[1]!).trim().replace(/\s+(?:slash)\s+/gi, "/").replace(/\s+/g, "-");
    const problem = branchNameProblem(name);
    return problem ? { say: problem } : { steps: [{ kind: "newBranch", name }] };
  }
  // Before branches: “go to the branches page” is a page.
  if ((m = t.match(/^(?:(?:open|show(?: me)?|go to|take me to|switch to|look at)(?: the| my)? )?(.+?)(?: (?:page|view|tab|section))?$/))) {
    const place = PLACES[m[1]!];
    if (place) return { steps: [{ kind: "open", place }] };
  }
  if ((m = text.match(/^(?:switch|change|go back|go|move|check ?out)(?: (?:to|over to))?(?: the)?(?: branch)? (.+?)(?: branch)?$/i)) && /branch|switch|check ?out|go back/i.test(text)) {
    const name = unquote(m[1]!);
    const w = which(name, pick(name, around.branches), "local branch");
    return "say" in w ? w : { steps: [{ kind: "switchBranch", name: w.one }] };
  }

  if ((m = text.match(/^(?:find|search(?: for)?|look for)(?: the| a| all| my)? commits?(?: (?:about|for|with|that (?:mention|say)s?|mentioning|by|called))? (.+)$/i)) || (m = text.match(/^search (?:the )?(?:history|commits) for (.+)$/i)))
    return { steps: [{ kind: "findCommits", query: unquote(m[1]!) }] };

  if (/^(?:replay|play back)(?: the| my)?(?: last)?(?: commit)?$/.test(t)) return { steps: [{ kind: "replay" }] };
  if (/^(?:watch|show me)(?: the| my)? (?:agents?|token burner|tokens burn|live view)(?: (?:write|work|live))?$/.test(t) || /^burn (?:some )?tokens$/.test(t)) return { steps: [{ kind: "watch" }] };

  m = text.match(/^(?:open|show(?: me)?|look at|select)(?: the)?(?: changes (?:in|to))? (.+)$/i);
  if (m) {
    const name = unquote(m[1]!);
    const w = which(name, pick(name, around.files, base), "changed file");
    // "Show me what the parser does" is a question, not a file that is missing.
    if ("say" in w) return Array.isArray(pick(name, around.files, base)) && /\.\w+$/.test(name) ? w : null;
    return { steps: [{ kind: "showFile", path: w.one }] };
  }
  return null;
}

const unquote = (s: string) => s.trim().replace(/^["“”'‘]+|["“”'’]+$/g, "");

/** A message as it should read: no wrapping quotes, first letter up. */
function tidy(s: string): string {
  const m = unquote(s);
  // "fix: …" is a Conventional Commits type, which is lower case on purpose.
  return /^[a-z]+(\([^)]*\))?!?:/.test(m) ? m : m.charAt(0).toUpperCase() + m.slice(1);
}

const TAKES_TEXT = (c: Clause) => !!c && "steps" in c && c.steps.some((s) => s.kind === "message");

/**
 * Reads an instruction with rules alone: no AI, no network, no tokens. All or nothing -- if any
 * part isn't understood, none of it is carried out.
 */
export function read(said: string, around: Around): Reading {
  const whole = said.trim().replace(/\s+/g, " ");
  const bare = whole.toLowerCase().replace(/[.!?,]+$/, "");
  if (/^(?:stop|cancel|never ?mind|abort|no)$/.test(bare)) return { kind: "control", do: "stop" };
  if (/^(?:wait|pause|hold on|hang on)$/.test(bare)) return { kind: "control", do: "pause" };
  if (/^(?:continue|resume|carry on|keep going)$/.test(bare)) return { kind: "control", do: "resume" };
  if (/^(?:yes|yep|yeah|ok|okay|go ahead|do it|confirm)$/.test(bare)) return { kind: "control", do: "yes" };

  const after = /^(?:also|and|then|after that)\b/i.test(whole);
  const text = whole.replace(/^(?:(?:no|actually|instead|also|and|then|after that|hey|ok(?:ay)?)\b[,.]?\s*)+/i, "");
  if (!text) return { kind: "unknown" };

  // Quoted text is one word as far as splitting goes: “fix a, then b” stays whole.
  const quoted: string[] = [];
  const held = text.replace(/"([^"]+)"|“([^”]+)”/g, (q) => `\uE000${quoted.push(q) - 1}\uE000`);
  const back = (s: string) => s.replace(/\uE000(\d+)\uE000/g, (_, i: string) => quoted[Number(i)] ?? "");

  const parts = held.split(/(\s*(?:[,;]|\.\s)\s*(?:and then\s+|then\s+|and\s+)?|\s+and then\s+|\s+then\s+|\s+and\s+)/i);
  const done: { c: NonNullable<Clause>; text: string }[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const part = parts[i]!;
    if (!part.trim()) continue;
    const c = clause(back(part), around);
    const last = done[done.length - 1];
    // Inside an unquoted message, words that aren't an instruction are more of the message:
    // "commit saying fix login and logout, then push".
    if (last && TAKES_TEXT(last.c) && !(c && "steps" in c)) {
      const longer = last.text + back(parts[i - 1] ?? " ") + back(part);
      const again = clause(longer, around);
      if (again && "steps" in again) {
        done[done.length - 1] = { c: again, text: longer };
        continue;
      }
    }
    if (!c) return { kind: "unknown" };
    done.push({ c, text: back(part) });
  }
  const no = done.find((d) => "say" in d.c);
  if (no && "say" in no.c) return { kind: "say", say: no.c.say };
  const steps = done.flatMap((d) => ("steps" in d.c ? d.c.steps : []));
  return steps.length ? { kind: "steps", steps, after } : { kind: "unknown" };
}

const PLACE_NAMES: Record<BurnerPlace, string> = {
  overview: "Overview",
  changes: "Changes",
  history: "History",
  files: "Files",
  branches: "Branches",
  remotes: "Remotes",
  pulls: "Pull requests",
  assistant: "Assistant",
  settings: "Settings",
};

/** A step in a few words, for the list and the pointer's flag. */
export function describe(s: BurnerStep): string {
  switch (s.kind) {
    case "open":
      return `Open ${PLACE_NAMES[s.place]}`;
    case "stageAll":
      return "Stage everything";
    case "unstageAll":
      return "Unstage everything";
    case "stageFile":
      return `Stage ${base(s.path)}`;
    case "unstageFile":
      return `Unstage ${base(s.path)}`;
    case "showFile":
      return `Show ${base(s.path)}`;
    case "message":
      return `Write “${s.text.split("\n")[0]}”`;
    case "suggestMessage":
      return "Ask AI for a message";
    case "commit":
      return "Commit";
    case "fetch":
      return "Fetch";
    case "pull":
      return "Pull";
    case "push":
      return "Push";
    case "newBranch":
      return `Create branch ${s.name}`;
    case "switchBranch":
      return `Switch to ${s.name}`;
    case "findCommits":
      return `Find commits: ${s.query}`;
    case "watch":
      return "Watch the agent";
    case "replay":
      return "Replay the last commit";
  }
}
