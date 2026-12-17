import { useCallback, useEffect, useRef, useState } from "react";
import type { RunningAgent } from "@/bindings/RunningAgent";
import { api } from "@/lib/api";
import { type BurnFile, type BurnLine, burnFile, fingerprint, freshLines, tokensFor } from "@/features/fun/burner";

/** How often the working tree is looked at again, even without a change event. */
const POLL_MS = 2000;
/** How often the process list is read: it changes far less often than files do. */
const AGENTS_MS = 5000;
/** A file changed this recently is "being written now". */
export const HOT_MS = 4000;
/** Files watched at most. */
const MAX_FILES = 30;

export interface LiveWatch {
  files: BurnFile[];
  changedAt: Record<string, number>;
  fresh: Record<string, Set<number>>;
  tokens: number;
  agents: RunningAgent[];
  /** The agents have been read at least once. */
  agentsKnown: boolean;
  now: number;
  hot: (path: string) => boolean;
  /** The most recently changed file, if any changed since watching began. */
  latest: string | null;
}

/** Who to name for a change, from the agents running in the repository. */
export function writerFor(agents: RunningAgent[]): string {
  if (agents.length === 0) return "You";
  if (agents.length === 1) return agents[0]!.name;
  const names = agents.map((a) => a.name);
  return `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

/**
 * The working tree's changes, read again every couple of seconds while `enabled`, and which files
 * moved since the last look -- plus which coding agents are running in the repository. What was
 * already changed when watching began is the baseline, not news. Only reads.
 */
export function useLiveWatch(id: number | undefined, enabled: boolean, revision: number): LiveWatch {
  const [files, setFiles] = useState<BurnFile[]>([]);
  const [changedAt, setChangedAt] = useState<Record<string, number>>({});
  const [fresh, setFresh] = useState<Record<string, Set<number>>>({});
  const [tokens, setTokens] = useState(0);
  const [agents, setAgents] = useState<RunningAgent[]>([]);
  const [agentsKnown, setAgentsKnown] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const prints = useRef<Record<string, { print: string; lines: BurnLine[] }>>({});
  const busy = useRef(false);
  /** The first look is the baseline; after it, a file appearing in the list is news too. */
  const looked = useRef(false);

  // A new repository, or watching switched on again: start from a clean baseline.
  useEffect(() => {
    prints.current = {};
    looked.current = false;
    setFiles([]);
    setChangedAt({});
    setFresh({});
    setTokens(0);
    setAgents([]);
    setAgentsKnown(false);
  }, [id, enabled]);

  const look = useCallback(async () => {
    if (id == null || busy.current) return;
    busy.current = true;
    try {
      const status = await api.status(id);
      const byPath = new Map<string, (typeof status.files)[number]>();
      for (const f of status.files) {
        if (f.submodule) continue;
        const had = byPath.get(f.path);
        // The working copy is what an agent writes to, so unstaged wins over staged.
        if (!had || had.area === "staged") byPath.set(f.path, f);
      }
      const out: BurnFile[] = [];
      for (const f of [...byPath.values()].slice(0, MAX_FILES)) {
        try {
          const diff = await api.diffFile(id, f.path, f.area, f.origPath);
          if (!diff.binary) out.push(burnFile(f.path, diff));
        } catch {
          // A file that vanished between the two reads is simply not shown this time.
        }
      }
      const t = Date.now();
      const moved: Record<string, number> = {};
      const newFresh: Record<string, Set<number>> = {};
      let spent = 0;
      for (const f of out) {
        const print = fingerprint(f);
        const before = prints.current[f.path];
        // Changed since the last look -- or changed for the first time since watching began.
        if ((before && before.print !== print) || (!before && looked.current)) {
          moved[f.path] = t;
          const n = freshLines(before?.lines, f.lines);
          newFresh[f.path] = n;
          n.forEach((i) => (spent += f.lines[i]?.text.length ?? 0));
        }
        prints.current[f.path] = { print, lines: f.lines };
      }
      looked.current = true;
      setFiles(out);
      if (Object.keys(moved).length > 0) {
        setChangedAt((c) => ({ ...c, ...moved }));
        setFresh((c) => ({ ...c, ...newFresh }));
        setTokens((n) => n + tokensFor(spent));
      }
    } catch {
      // Status failing is shown everywhere else in the app; here it only means "no news".
    } finally {
      busy.current = false;
    }
  }, [id]);

  const lookForAgents = useCallback(async () => {
    if (id == null) return;
    try {
      setAgents(await api.agentsRunning(id));
    } catch {
      setAgents([]);
    }
    setAgentsKnown(true);
  }, [id]);

  useEffect(() => {
    if (!enabled) return;
    void look();
  }, [enabled, revision, look]);

  useEffect(() => {
    if (!enabled) return;
    void lookForAgents();
    const a = window.setInterval(() => void lookForAgents(), AGENTS_MS);
    const f = window.setInterval(() => {
      setNow(Date.now());
      void look();
    }, POLL_MS);
    return () => {
      window.clearInterval(a);
      window.clearInterval(f);
    };
  }, [enabled, look, lookForAgents]);

  const hot = useCallback((path: string) => now - (changedAt[path] ?? 0) < HOT_MS, [now, changedAt]);
  const latest = Object.entries(changedAt).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return { files, changedAt, fresh, tokens, agents, agentsKnown, now, hot, latest };
}

/**
 * The agent to show at a file: the one whose working folder holds it most closely (an agent
 * started in `src/` beats one started at the root), else the first one running. The process list
 * says where an agent runs, not which bytes it wrote, so with several this is the likeliest.
 */
export function agentFor(path: string, agents: RunningAgent[]): RunningAgent | null {
  let best: RunningAgent | null = null;
  let depth = -1;
  for (const a of agents) {
    const inside = a.folder === "" || path === a.folder || path.startsWith(`${a.folder}/`);
    const d = a.folder === "" ? 0 : a.folder.split("/").length;
    if (inside && d > depth) {
      best = a;
      depth = d;
    }
  }
  return best ?? agents[0] ?? null;
}

/** Each agent's colour, like each person's in a shared spreadsheet. Tokens only. */
const COLOURS = ["var(--accent)", "var(--file-markup)", "var(--file-data)", "var(--file-config)", "var(--warning)", "var(--file-style)"];

export function agentColour(agent: RunningAgent | null, agents: RunningAgent[]): string {
  if (!agent) return "var(--text-muted)";
  const i = agents.findIndex((a) => a.pid === agent.pid);
  return COLOURS[(i < 0 ? 0 : i) % COLOURS.length]!;
}

/** "OC", "CC", "G": two letters from the name's words, one for a single word. */
export function initials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words.slice(0, 2).map((w) => w[0]) : [words[0]?.[0] ?? "?"]).join("").toUpperCase();
}
