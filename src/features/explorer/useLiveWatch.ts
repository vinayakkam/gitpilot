import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentWriter } from "@/bindings/AgentWriter";
import type { RunningAgent } from "@/bindings/RunningAgent";
import { api } from "@/lib/api";
import { type BurnEvent, type BurnFile, type BurnLine, MAX_EVENTS, burnFile, fingerprint, freshLines, tokensFor } from "@/features/fun/burner";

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
  /** Each burst of writing seen, newest first (at most MAX_EVENTS). */
  events: BurnEvent[];
  /** Watching is on hold: nothing is read and nothing is counted. */
  paused: boolean;
  setPaused: (paused: boolean) => void;
  /** Back to zero: the counter, the activity, and a new baseline. */
  reset: () => void;
  /** Claude Code sessions and subagents at work here, from their own transcripts. */
  writers: AgentWriter[];
  /** Who is writing a file: the session or subagent that wrote it, else the agent running there. */
  who: (path: string) => Who | null;
}

/** Whoever a change is credited to. */
export interface Who {
  key: string;
  name: string;
  /** The model id, when the transcript names one. */
  model: string | null;
  subagent: boolean;
  colour: string;
}

/**
 * Events seen before the transcript said who wrote them were put down to you. Once a writer's
 * own record names the file within REATTRIBUTE_MS of the event, the event is theirs.
 */
export const REATTRIBUTE_MS = 30_000;
export function reattribute(events: BurnEvent[], writers: AgentWriter[]): BurnEvent[] {
  let changed = false;
  const out = events.map((e) => {
    if (e.agent !== "You") return e;
    let best: { w: AgentWriter; gap: number } | null = null;
    for (const w of writers) {
      const f = w.files.find((x) => x.path === e.path);
      const gap = f ? Math.abs(f.at - e.at) : Infinity;
      if (gap < REATTRIBUTE_MS && (!best || gap < best.gap)) best = { w, gap };
    }
    if (!best) return e;
    changed = true;
    return { ...e, agent: writerName(best.w), model: best.w.model };
  });
  return changed ? out : events;
}

/** A transcript's write counts for a change this long afterwards. */
export const CREDIT_MS = 120_000;

/** What to call a writer: the subagent's own description, or Claude Code for a session. */
export const writerName = (w: AgentWriter) => (w.subagent ? w.label : "Claude Code");

/** A writer's colour, stable while it works: by its place among the writers sorted by id. */
export function writerColour(w: AgentWriter, writers: AgentWriter[]): string {
  const order = [...writers].sort((a, b) => Number(a.subagent) - Number(b.subagent) || a.id.localeCompare(b.id));
  return COLOURS[Math.max(0, order.findIndex((x) => x.id === w.id)) % COLOURS.length]!;
}

/**
 * Who to credit a change to `path` with. A session or subagent whose own Write/Edit call named the
 * file within CREDIT_MS is direct evidence and wins (the latest such call). Otherwise the agent
 * the process list puts closest to the file, as before; with neither, nobody (you).
 */
export function whoFor(path: string, writers: AgentWriter[], agents: RunningAgent[], now: number): Who | null {
  let best: { w: AgentWriter; at: number } | null = null;
  for (const w of writers) {
    const f = w.files.find((x) => x.path === path);
    if (f && now - f.at < CREDIT_MS && (!best || f.at > best.at)) best = { w, at: f.at };
  }
  if (best) return { key: best.w.id, name: writerName(best.w), model: best.w.model, subagent: best.w.subagent, colour: writerColour(best.w, writers) };
  const a = agentFor(path, agents);
  return a ? { key: `pid-${a.pid}`, name: a.name, model: null, subagent: false, colour: agentColour(a, agents) } : null;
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
  const [events, setEvents] = useState<BurnEvent[]>([]);
  const [paused, setPausedState] = useState(false);
  const agentsRef = useRef<RunningAgent[]>([]);
  const [writers, setWriters] = useState<AgentWriter[]>([]);
  const writersRef = useRef<AgentWriter[]>([]);
  const prints = useRef<Record<string, { print: string; lines: BurnLine[] }>>({});
  const busy = useRef(false);
  /** The first look is the baseline; after it, a file appearing in the list is news too. */
  const looked = useRef(false);
  /**
   * Goes up whenever the baseline is thrown away. A look that started before then is about another
   * repository, or a count that was reset, and must leave no trace.
   */
  const round = useRef(0);

  // A new repository, or watching switched on again: start from a clean baseline.
  useEffect(() => {
    round.current++;
    prints.current = {};
    looked.current = false;
    setFiles([]);
    setChangedAt({});
    setFresh({});
    setTokens(0);
    setAgents([]);
    setAgentsKnown(false);
    setEvents([]);
    setPausedState(false);
    agentsRef.current = [];
    setWriters([]);
    writersRef.current = [];
  }, [id, enabled]);

  /** What changed while paused (or before a reset) is the new baseline, not news. */
  const rebase = useCallback(() => {
    round.current++;
    prints.current = {};
    looked.current = false;
  }, []);
  const setPaused = useCallback(
    (p: boolean) => {
      if (!p) rebase();
      setPausedState(p);
    },
    [rebase],
  );
  const reset = useCallback(() => {
    rebase();
    setChangedAt({});
    setFresh({});
    setTokens(0);
    setEvents([]);
  }, [rebase]);

  const look = useCallback(async () => {
    if (id == null || busy.current) return;
    busy.current = true;
    const mine = round.current;
    const stale = () => round.current !== mine;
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
      if (stale()) return;
      // A file that went back to how it was starts over: the same change made again is news again.
      for (const p of Object.keys(prints.current)) if (!byPath.has(p)) delete prints.current[p];
      const t = Date.now();
      // Something changed: ask the transcripts again first, so the change is credited to whoever
      // just wrote it rather than to who was writing five seconds ago.
      if (looked.current && out.some((f) => prints.current[f.path]?.print !== fingerprint(f))) {
        try {
          const found = await api.agentWriters(id);
          if (stale()) return;
          writersRef.current = found;
          setWriters(writersRef.current);
          setEvents((e) => reattribute(e, writersRef.current));
        } catch {
          // Unchanged: the last list stands.
        }
      }
      const moved: Record<string, number> = {};
      const newFresh: Record<string, Set<number>> = {};
      const burst: BurnEvent[] = [];
      let spent = 0;
      for (const f of out) {
        const print = fingerprint(f);
        const before = prints.current[f.path];
        // Changed since the last look -- or changed for the first time since watching began.
        if ((before && before.print !== print) || (!before && looked.current)) {
          moved[f.path] = t;
          const n = freshLines(before?.lines, f.lines);
          newFresh[f.path] = n;
          let chars = 0;
          let adds = 0;
          let dels = 0;
          n.forEach((i) => {
            const l = f.lines[i];
            if (!l) return;
            chars += l.text.length;
            if (l.kind === "add") adds++;
            else if (l.kind === "del") dels++;
          });
          spent += chars;
          if (adds + dels > 0) {
            const w = whoFor(f.path, writersRef.current, agentsRef.current, t);
            burst.push({ at: t, path: f.path, agent: w?.name ?? "You", model: w?.model ?? null, adds, dels, tokens: tokensFor(chars) });
          }
        }
        prints.current[f.path] = { print, lines: f.lines };
      }
      looked.current = true;
      setFiles(out);
      if (Object.keys(moved).length > 0) {
        setChangedAt((c) => ({ ...c, ...moved }));
        setFresh((c) => ({ ...c, ...newFresh }));
        setTokens((n) => n + tokensFor(spent));
        if (burst.length > 0) setEvents((e) => [...burst, ...e].slice(0, MAX_EVENTS));
        // A transcript is often written a moment after the file: look again shortly for whoever
        // wrote what could not be credited yet.
        if (burst.some((b) => b.agent === "You")) {
          window.setTimeout(() => {
            void api
              .agentWriters(id)
              .then((found) => {
                if (stale()) return;
                writersRef.current = found;
                setWriters(found);
                setEvents((e) => reattribute(e, found));
              })
              .catch(() => {});
          }, 1500);
        }
      }
    } catch {
      // Status failing is shown everywhere else in the app; here it only means "no news".
    } finally {
      busy.current = false;
    }
  }, [id]);

  const current = useRef(id);
  current.current = id;
  const lookForAgents = useCallback(async () => {
    if (id == null) return;
    // Pausing and resetting don't change who is here; another repository does.
    const other = () => current.current !== id;
    try {
      const found = await api.agentsRunning(id);
      if (other()) return;
      agentsRef.current = found;
      setAgents(found);
    } catch {
      if (other()) return;
      agentsRef.current = [];
      setAgents([]);
    }
    try {
      const found = await api.agentWriters(id);
      if (other()) return;
      writersRef.current = found;
      setWriters(found);
      setEvents((e) => reattribute(e, found));
    } catch {
      // Claude Code's folder unreadable or absent: the process list still says who runs here.
    }
    setAgentsKnown(true);
  }, [id]);

  const watching = enabled && !paused;
  useEffect(() => {
    if (!watching) return;
    void look();
  }, [watching, revision, look]);

  useEffect(() => {
    if (!watching) return;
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
  }, [watching, look, lookForAgents]);

  const hot = useCallback((path: string) => !paused && now - (changedAt[path] ?? 0) < HOT_MS, [paused, now, changedAt]);
  const latest = Object.entries(changedAt).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const who = useCallback((path: string) => whoFor(path, writers, agents, now), [writers, agents, now]);
  return { files, changedAt, fresh, tokens, agents, agentsKnown, now, hot, latest, events, paused, setPaused, reset, writers, who };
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
