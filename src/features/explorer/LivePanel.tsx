import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, Bot, CircleCheck, CircleDashed, CornerDownRight, Flame, MousePointer2, Pause, PenLine, Play, RotateCcw, Square, User } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { FileGlyph } from "@/components/ui/FileGlyph";
import { Segmented } from "@/components/ui/Segmented";
import { cx } from "@/components/ui/cx";
import { api } from "@/lib/api";
import { modKey } from "@/lib/platform";
import { ago, type BurnEvent, type BurnFile, type BurnLine, burnFile, burnRate, burnSeries, compact, flameLevel, modelLabel, tallyByAgent, tokensFor } from "@/features/fun/burner";
import { openTokenBurner } from "@/features/burner/openTokenBurner";
import { IDLE, type Playback, advance, enqueue, speedFor } from "./playback";
import { agentColour, initials, type LiveWatch, type Who, writerColour, writerName } from "./useLiveWatch";

/** Milliseconds a replayed character takes. Agents type unevenly, so this is a range. */
const FAST = 6;
const SLOW = 26;
/** Files replayed from the last commit, at most. */
const REPLAY_FILES = 6;

type Mode = "live" | "replay";
type FileState = "queued" | "writing" | "done";
/** Where the replay is: which file, which line, how much of that line. */
type Cursor = { file: number; line: number; ch: number };

const split = (path: string) => {
  const i = path.lastIndexOf("/");
  return i < 0 ? { dir: "", name: path } : { dir: path.slice(0, i + 1), name: path.slice(i + 1) };
};

/** A finished subagent leaves the bar this long after its last word. */
const GONE_MS = 60_000;
/** A session or subagent silent this long has stopped, whatever its file says. */
const IDLE_MS = 5 * 60_000;

/**
 * A subagent's badge is its model's initial (S for Sonnet, H for Haiku): two subagents' own
 * descriptions often start alike ("Writes the…"), their models tell them apart at a glance.
 */
export const lettersFor = (name: string, model: string | null, subagent: boolean) => (subagent && model ? (modelLabel(model)?.[0] ?? initials(name)) : initials(name));

/** "Claude Code (Opus 5.5)", "Writes the tests (Haiku 5.5)". */
export const describe = (w: Who) => (w.model ? `${w.name} (${modelLabel(w.model)})` : w.name);

const STATE_WORDS: Record<FileState, string> = { queued: "next", writing: "being written", done: "done" };
const NONE = new Set<number>();

function StateIcon({ state }: { state: FileState }) {
  if (state === "done") return <CircleCheck size={13} aria-hidden className="shrink-0 text-success" />;
  if (state === "writing") return <PenLine size={13} aria-hidden className="shrink-0 animate-pulse text-accent-text" />;
  return <CircleDashed size={13} aria-hidden className="shrink-0 text-faint" />;
}

/** One file's lines, with a gutter and +/− like a diff, the last one still being typed. */
/** A collaborator's cursor: a caret in their colour with their name on a flag, as in a shared sheet. */
function Cursor({ name, colour }: { name: string; colour: string }) {
  return (
    <span className="relative inline-block h-4 w-0.5 translate-y-0.5 animate-pulse" style={{ background: colour }} aria-hidden>
      <span className="absolute -top-4 left-0 whitespace-nowrap rounded-sm px-1 font-sans text-[10px] font-medium leading-4 text-on-accent" style={{ background: colour }}>
        {name}
      </span>
    </span>
  );
}

/** Someone's round badge: initials on their colour. */
export function Avatar({ name, colour, size = 18, ring, letters }: { name: string; colour: string; size?: number; ring?: boolean; letters?: string }) {
  return (
    <span
      title={name}
      aria-hidden
      className={cx("inline-flex shrink-0 items-center justify-center rounded-full font-sans font-semibold text-on-accent", ring && "ring-2 ring-offset-1 ring-offset-surface")}
      style={{ background: colour, width: size, height: size, fontSize: Math.round(size * 0.45), ["--tw-ring-color" as string]: colour }}
    >
      {letters ?? initials(name)}
    </span>
  );
}

/** How fast a live line is typed: characters per tick, and the pause at the end of a line. */
const LIVE_TICK = 14;
const LIVE_LINE_PAUSE = 45;
/** A finished file stays on screen this long before the next one starts. */
const LIVE_HOLD = 900;

/**
 * A file's change with the lines that just arrived typed out one by one, under the writer's
 * cursor -- the way a shared spreadsheet shows someone else filling a row in. Lines that were
 * already there are shown at once; each new one keeps a bar in its writer's colour.
 */
function LiveLines({ lines, fresh, stamp, name, colour, speed = 1, onDone, follow = true }: { lines: BurnLine[]; fresh: Set<number>; stamp: number; name: string; colour: string; speed?: number; onDone?: () => void; follow?: boolean }) {
  const order = useMemo(() => [...fresh].sort((a, b) => a - b), [fresh]);
  const [pos, setPos] = useState({ k: 0, ch: 0, stamp });
  // A new burst of changes starts the typing again from its first new line.
  const k = pos.stamp === stamp ? pos.k : 0;
  const typed = pos.stamp === stamp ? pos.ch : 0;
  const at = { k, ch: typed };
  const done = k >= order.length;
  useEffect(() => {
    if (done) return;
    const i = order[k]!;
    const text = lines[i]?.text ?? "";
    const t = window.setTimeout(
      () => {
        const ch = typed + (2 + Math.floor(Math.random() * 4)) * speed;
        setPos(ch < text.length && lines[i]?.kind === "add" ? { k, ch, stamp } : { k: k + 1, ch: 0, stamp });
      },
      typed >= text.length - 1 ? LIVE_LINE_PAUSE / speed : LIVE_TICK,
    );
    return () => window.clearTimeout(t);
  }, [k, typed, done, order, lines, stamp, speed]);
  // The whole file has been written out: hold it a moment, then say so (once per change).
  const told = useRef(-1);
  useEffect(() => {
    if (!done || told.current === stamp) return;
    const t = window.setTimeout(() => {
      told.current = stamp;
      onDone?.();
    }, LIVE_HOLD);
    return () => window.clearTimeout(t);
  }, [done, stamp, onDone]);
  // Keep the line being typed in view -- scrolling the code pane only, never the page around it.
  const caret = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = caret.current;
    const box = el?.closest<HTMLElement>("[data-live-scroll]");
    if (!follow || !el || !box) return;
    const line = el.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    if (line.bottom > view.bottom - 8) box.scrollTop += line.bottom - view.bottom + 48;
    else if (line.top < view.top) box.scrollTop -= view.top - line.top + 8;
  }, [k, typed, follow]);
  const current = done ? -1 : order[at.k]!;
  const hidden = new Set(order.slice(at.k + 1));
  return (
    <div className="pt-4 font-mono text-sm leading-relaxed">
      {lines.map((l, i) => {
        if (hidden.has(i)) return null;
        const isNew = fresh.has(i);
        const typing = i === current;
        const text = typing && l.kind === "add" ? l.text.slice(0, at.ch) : l.text;
        return (
          <div
            key={i}
            ref={typing ? caret : undefined}
            className={cx("flex whitespace-pre-wrap break-all border-l-2", l.kind === "add" && (isNew ? "bg-added-bg-strong" : "bg-added-bg"), l.kind === "del" && (isNew ? "bg-removed-bg-strong" : "bg-removed-bg"))}
            style={{ borderLeftColor: isNew ? colour : "transparent" }}
          >
            <span className="w-10 shrink-0 select-none pr-2 text-right text-faint">{l.no ?? ""}</span>
            <span className={cx("w-4 shrink-0 select-none", l.kind === "add" ? "text-added" : l.kind === "del" ? "text-removed" : "text-faint")}>
              {l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}
            </span>
            <span className="min-w-0 flex-1">
              {text}
              {(typing || (done && i === order[order.length - 1])) && <Cursor name={name} colour={colour} />}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Lines({ lines, typing, fresh, tag }: { lines: BurnLine[]; typing?: { line: number; ch: number } | null; fresh?: Set<number>; tag?: { name: string; colour: string } }) {
  const shown = typing ? lines.slice(0, typing.line + 1) : lines;
  return (
    <div className={cx("font-mono text-sm leading-relaxed", tag && "pt-4")}>
      {shown.map((l, i) => {
        const text = typing && i === typing.line ? l.text.slice(0, typing.ch) : l.text;
        const isNew = fresh?.has(i);
        return (
          <div
            key={i}
            className={cx(
              "flex whitespace-pre-wrap break-all",
              l.kind === "add" && (isNew ? "bg-added-bg-strong" : "bg-added-bg"),
              l.kind === "del" && (isNew ? "bg-removed-bg-strong" : "bg-removed-bg"),
            )}
          >
            <span className="w-10 shrink-0 select-none pr-2 text-right text-faint">{l.no ?? ""}</span>
            <span className={cx("w-4 shrink-0 select-none", l.kind === "add" ? "text-added" : l.kind === "del" ? "text-removed" : "text-faint")}>
              {l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}
            </span>
            <span className="min-w-0 flex-1">
              {text}
              {typing && i === typing.line && (tag ? <Cursor name={tag.name} colour={tag.colour} /> : <span className="ml-px inline-block h-4 w-2 translate-y-0.5 animate-pulse bg-accent" aria-hidden />)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Who is at work here: each running agent, how long for and where, or "no agent". */
function AgentBar({ live, writing }: { live: LiveWatch; writing: string[] }) {
  const { agents, agentsKnown: known, now, events } = live;
  // A subagent that finished a while ago is history, not someone at work.
  const writers = live.writers.filter((w) => now - w.active < (w.finished ? GONE_MS : IDLE_MS));
  const tally = useMemo(() => new Map(tallyByAgent(events).map((t) => [t.agent, t])), [events]);
  const mine = tally.get("You");
  if (!known) return <p className="text-sm text-muted">Looking for coding agents in this repository…</p>;
  if (agents.length === 0 && writers.length === 0)
    return (
      <p className="flex items-center gap-1.5 text-sm text-muted">
        <User size={14} aria-hidden className="shrink-0" />
        No coding agent is running in this repository, so changes here are yours.
        {mine && <span className="text-faint">· you: {compact(mine.tokens)} tokens</span>}
      </p>
    );
  // Sessions first, each followed by its subagents.
  const sessions = writers.filter((w) => !w.subagent);
  const orphans = writers.filter((w) => w.subagent && !sessions.some((s) => s.session === w.session));
  const ordered = [...sessions.flatMap((s) => [s, ...writers.filter((w) => w.subagent && w.session === s.session)]), ...orphans];
  return (
    <div className="flex flex-col gap-1.5">
      <ul aria-label="Coding agents at work here" className="flex flex-wrap gap-1.5">
        {agents.map((a) => {
          const busy = writing.filter((p) => live.who(p)?.key === `pid-${a.pid}`);
          return (
            <li key={a.pid} className="flex items-center gap-1.5 rounded-full border border-border bg-surface-2 py-0.5 pl-0.5 pr-2.5 text-sm" title={`Process ${a.pid}`}>
              <Avatar name={a.name} colour={agentColour(a, agents)} ring={busy.length > 0} />
              <span className="font-medium">{a.name}</span>
              <span className="text-muted">
                {busy.length > 0 ? `writing ${busy.map((p) => split(p).name).join(", ")}` : "running"}
                {a.folder ? ` in ${a.folder}/` : ""} · started {ago(now - a.started * 1000)}
                {tally.get(a.name) && writers.length === 0 && ` · ${compact(tally.get(a.name)!.tokens)} tokens`}
              </span>
            </li>
          );
        })}
        {mine && (
          <li className="flex items-center gap-1.5 rounded-full border border-border py-0.5 pl-1.5 pr-2.5 text-sm">
            <User size={14} aria-hidden className="shrink-0 text-muted" />
            <span className="font-medium">You</span>
            <span className="text-muted">{compact(mine.tokens)} tokens</span>
          </li>
        )}
      </ul>
      {ordered.length > 0 && (
        <ul aria-label="Sessions and subagents" className="flex flex-wrap gap-1.5">
          {ordered.map((w) => {
            const name = writerName(w);
            const busy = writing.filter((p) => live.who(p)?.key === w.id);
            const model = modelLabel(w.model);
            const t = tally.get(name);
            return (
              <li
                key={w.id}
                className={cx("flex items-center gap-1.5 rounded-full border border-border py-0.5 pl-0.5 pr-2.5 text-sm", busy.length > 0 ? "bg-surface-2" : "bg-surface", w.finished && "opacity-60")}
                title={w.subagent ? `Subagent${w.agentType ? ` (${w.agentType})` : ""} of Claude Code session ${w.session.slice(0, 8)}` : `Claude Code session ${w.session.slice(0, 8)}`}
              >
                {w.subagent && <CornerDownRight size={12} aria-hidden className="ml-1 shrink-0 text-faint" />}
                <Avatar name={name} colour={writerColour(w, writers)} ring={busy.length > 0} letters={lettersFor(name, w.model, w.subagent)} />
                <span className="max-w-56 truncate font-medium">{name}</span>
                {model && (
                  <span className="flex items-center gap-0.5 rounded-sm bg-surface-3 px-1 text-xs text-muted">
                    <Bot size={11} aria-hidden />
                    {model}
                  </span>
                )}
                <span className="text-muted">
                  {w.subagent ? "subagent" : "session"}
                  {busy.length > 0 ? ` · writing ${busy.map((p) => split(p).name).join(", ")}` : w.finished ? " · finished" : ` · active ${ago(now - w.active)}`}
                  {t && ` · ${compact(t.tokens)} tokens`}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The burn rate over the last five minutes, one bar per ten seconds. */
export function Sparkline({ series, label }: { series: number[]; label: string }) {
  const max = Math.max(1, ...series);
  const w = 3;
  const gap = 1;
  return (
    <svg role="img" aria-label={label} width={series.length * (w + gap)} height="16" className="shrink-0 text-conflict">
      <title>{label}</title>
      {series.map((v, i) => {
        const h = v > 0 ? Math.max(2, (v / max) * 16) : 1;
        return <rect key={i} x={i * (w + gap)} y={16 - h} width={w} height={h} rx="0.5" fill="currentColor" opacity={v > 0 ? 0.45 + (0.55 * v) / max : 0.2} />;
      })}
    </svg>
  );
}

/** What happened, newest first: who wrote how many lines into which file, and when. */
function Activity({ live, onPick }: { live: LiveWatch; onPick: (path: string) => void }) {
  const { events, agents, writers, now } = live;
  const colourOf = (e: BurnEvent) => {
    const w = writers.find((x) => writerName(x) === e.agent);
    if (w) return writerColour(w, writers);
    const a = agents.find((x) => x.name === e.agent);
    return a ? agentColour(a, agents) : null;
  };
  return (
    <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded border border-border bg-surface">
      <h3 className="border-b border-border px-2 py-1 text-xs font-semibold text-muted">Activity</h3>
      <ol aria-label="Activity" className="min-h-0 flex-1 overflow-y-auto p-1">
        {events.map((e) => {
          const colour = colourOf(e);
          const model = modelLabel(e.model);
          return (
            <li key={`${e.at}-${e.path}`} className="gp-pop">
              <button type="button" onClick={() => onPick(e.path)} title={e.path} className="flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-xs hover:bg-surface-2">
                {colour ? <Avatar name={e.agent} colour={colour} size={14} letters={lettersFor(e.agent, e.model ?? null, writers.some((w) => w.subagent && writerName(w) === e.agent))} /> : <User size={12} aria-hidden className="shrink-0 text-muted" />}
                <span className="min-w-0 flex-1 truncate">
                  <span className="font-medium">{e.agent}</span>
                  {model && <span className="text-faint"> ({model})</span>} <span className="text-muted">in</span> {split(e.path).name}
                </span>
                <span className="text-added">+{e.adds}</span>
                <span className="text-removed">−{e.dels}</span>
                <span className="w-14 shrink-0 text-right text-faint">{ago(now - e.at)}</span>
              </button>
            </li>
          );
        })}
        {events.length === 0 && <li className="px-1 py-0.5 text-xs text-muted">Nothing written since watching began.</li>}
      </ol>
    </div>
  );
}

/**
 * Token burner mode, in Files.
 *
 * Live follows the working tree while an agent (or you) edits it: the files being touched, each
 * with its state and +/− count, and the file in hand as a diff with the lines that just appeared
 * marked. Above it, which coding agent is running in this repository -- from the process list, so
 * a change while exactly one agent runs is credited to it, and with none, to you.
 *
 * Replay types the last commit out again, file after file. No model is called, nothing is spent,
 * and nothing in the repository changes in either mode.
 */
export function LivePanel({ repoId, live, focus, onFocus }: { repoId: number; live: LiveWatch; focus: string | null; onFocus: (path: string | null) => void }) {
  const [mode, setMode] = useState<Mode>("live");
  const body = useRef<HTMLDivElement>(null);

  // Replay.
  const [title, setTitle] = useState("");
  const [files, setFiles] = useState<BurnFile[]>([]);
  const [cursor, setCursor] = useState<Cursor>({ file: 0, line: 0, ch: 0 });
  const [stopped, setStopped] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const stop = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);

  useEffect(() => {
    if (mode !== "replay") return;
    let alive = true;
    setFiles([]);
    setNote(null);
    setCursor({ file: 0, line: 0, ch: 0 });
    setStopped(false);
    void (async () => {
      try {
        const page = await api.log(repoId, { rev: null, skip: 0, limit: 1, search: null, path: null });
        const head = page.commits[0];
        if (!head) {
          if (alive) setNote("There are no commits yet. Burning tokens on an empty repository instead.");
          return;
        }
        const detail = await api.commitGet(repoId, head.hash);
        if (!alive) return;
        setTitle(head.subject);
        const out: BurnFile[] = [];
        for (const f of detail.files.filter((x) => !x.binary).slice(0, REPLAY_FILES)) {
          const diff = await api.commitDiffFile(repoId, head.hash, f.path, f.origPath);
          if (!alive) return;
          const b = burnFile(f.path, diff);
          if (b.lines.length > 0) out.push(b);
        }
        if (!alive) return;
        if (out.length === 0) setNote("Nothing readable changed in the last commit. Burning tokens on an empty file instead.");
        setFiles(out);
      } catch {
        if (alive) setNote("Couldn't read the last commit. Burning tokens on this apology instead.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [repoId, mode]);

  useEffect(() => {
    if (mode !== "replay" || stopped || files.length === 0) return;
    const f = files[cursor.file];
    if (!f) return;
    const line = f.lines[cursor.line];
    const tick = () => {
      if (!line) return;
      const ch = cursor.ch + 1 + Math.floor(Math.random() * 3);
      if (ch < line.text.length) return setCursor({ ...cursor, ch });
      if (cursor.line + 1 < f.lines.length) return setCursor({ file: cursor.file, line: cursor.line + 1, ch: 0 });
      if (cursor.file + 1 < files.length) return setCursor({ file: cursor.file + 1, line: 0, ch: 0 });
      setCursor({ ...cursor, ch: line.text.length });
      setStopped(true);
    };
    const endOfLine = !!line && cursor.ch >= line.text.length - 1;
    const delay = cursor.line === 0 && cursor.ch === 0 ? 450 : endOfLine ? 140 : FAST + Math.random() * (SLOW - FAST);
    timer.current = window.setTimeout(tick, delay);
    return stop;
  }, [mode, stopped, files, cursor, stop]);

  useEffect(() => stop, [stop]);

  const replayState = (i: number): FileState => (i < cursor.file || (stopped && i === cursor.file) ? "done" : i === cursor.file && !stopped ? "writing" : "queued");
  const replayTokens = useMemo(() => {
    let chars = 0;
    files.forEach((f, i) => {
      if (i < cursor.file) chars += f.lines.reduce((n, l) => n + l.text.length + 1, 0);
      else if (i === cursor.file) chars += f.lines.slice(0, cursor.line).reduce((n, l) => n + l.text.length + 1, 0) + cursor.ch;
    });
    return tokensFor(chars);
  }, [files, cursor]);
  const typedCounts = (f: BurnFile, i: number) => {
    const upto = replayState(i) === "done" ? f.lines.length : i === cursor.file ? cursor.line + 1 : 0;
    const part = f.lines.slice(0, upto);
    return { adds: part.filter((l) => l.kind === "add").length, dels: part.filter((l) => l.kind === "del").length };
  };

  useEffect(() => {
    if (mode === "replay" && !focus && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [cursor, mode, focus]);

  // Live playback, one file at a time: changed files queue up and are typed out in turn.
  const [pb, setPb] = useState<Playback>(IDLE);
  const seen = useRef<Record<string, number>>({});
  const changedAt = live.changedAt;
  useEffect(() => {
    if (Object.keys(changedAt).length === 0) {
      // Reset, or watching started again.
      seen.current = {};
      setPb(IDLE);
      return;
    }
    const changed = Object.entries(changedAt)
      .filter(([p, at]) => at > (seen.current[p] ?? 0))
      .sort((a, b) => a[1] - b[1]);
    if (changed.length === 0) return;
    for (const [p, at] of changed) seen.current[p] = at;
    setPb((cur) => enqueue(cur, changed));
  }, [changedAt]);
  const finished = useCallback(() => setPb((cur) => advance(cur, changedAt)), [changedAt]);
  const playing = mode === "live" ? pb.playing : null;
  // Whether the code pane keeps the cursor in view; scrolling by hand turns it off until the next file.
  const [trail, setTrail] = useState(true);
  const playingKey = playing ? `${playing.path}:${playing.stamp}` : "";
  useEffect(() => setTrail(true), [playingKey]);

  const list = mode === "replay" ? files : [...live.files].sort((a, b) => (live.changedAt[b.path] ?? 0) - (live.changedAt[a.path] ?? 0));
  // Follow the agent unless a file was picked: the file being played back, else the latest.
  const followed = mode === "replay" ? files[cursor.file]?.path : (playing?.path ?? live.latest ?? list[0]?.path);
  const shownPath = (focus && list.some((f) => f.path === focus) ? focus : followed) ?? null;
  const shownIndex = list.findIndex((f) => f.path === shownPath);
  const shown = list[shownIndex];
  const shownWho = shown && mode === "live" ? live.who(shown.path) : null;
  const writingNow = live.files.filter((f) => f.path === playing?.path || live.hot(f.path));
  const tokens = mode === "replay" ? replayTokens : live.tokens;
  const rate = burnRate(live.events, live.now);
  const series = useMemo(() => burnSeries(live.events, live.now), [live.events, live.now]);
  const level = mode === "replay" ? (stopped ? 0 : 2) : live.paused ? 0 : Math.max(flameLevel(rate), writingNow.length > 0 ? 1 : 0);

  const summary =
    mode === "replay"
      ? files.length > 0
        ? `${Math.min(cursor.file + (stopped ? 1 : 0), files.length)} of ${files.length} files written`
        : ""
      : live.files.length === 0
        ? "Nothing is changed yet. Start your agent and its files appear here as it writes them."
        : `${live.files.length} changed ${live.files.length === 1 ? "file" : "files"}${writingNow.length > 0 ? ` · ${writingNow.length} being written now` : ""}`;

  return (
    <section aria-label="Live" className="flex h-full min-h-0 flex-1 flex-col gap-2 overflow-hidden p-3">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented<Mode>
          label="What to watch"
          size="sm"
          value={mode}
          onChange={(m) => {
            stop();
            setMode(m);
            onFocus(null);
          }}
          options={[
            { value: "live", label: "Live" },
            { value: "replay", label: "Replay the last commit" },
          ]}
        />
        <span className="flex items-center gap-1.5 text-sm text-muted" aria-live="polite">
          <span className="inline-flex w-5 justify-center" data-flame={level}>
            <Flame
              size={[14, 15, 17, 20][level]}
              className={cx("shrink-0", level === 0 ? "text-muted" : level === 3 ? "text-danger" : "text-conflict", level === 2 && "gp-flicker", level === 3 && "gp-flicker-fast")}
              aria-hidden
            />
          </span>
          {tokens.toLocaleString()} tokens burned
          {mode === "live" && !live.paused && rate > 0 && <span className="text-faint">· {compact(rate)} a minute</span>}
          {mode === "live" && live.paused && <span className="text-faint">· paused</span>}
          {summary && <span className="text-faint">· {summary}</span>}
        </span>
        {mode === "live" && live.events.length > 0 && <Sparkline series={series} label={`Tokens burned over the last five minutes, ${compact(series.reduce((a, b) => a + b, 0))} in all`} />}
        <span className="flex-1" />
        {focus && (
          <Button size="sm" variant="ghost" onClick={() => onFocus(null)}>
            Follow the agent
          </Button>
        )}
        {mode === "live" && (
          <>
            <Button size="sm" variant="ghost" icon={live.paused ? <Play size={12} /> : <Pause size={12} />} onClick={() => live.setPaused(!live.paused)}>
              {live.paused ? "Resume" : "Pause"}
            </Button>
            <Button size="sm" variant="ghost" icon={<RotateCcw size={12} />} disabled={live.tokens === 0 && live.events.length === 0} onClick={live.reset} title="Start counting from zero">
              Reset
            </Button>
          </>
        )}
        <Button size="sm" icon={<MousePointer2 size={12} />} onClick={openTokenBurner} title={`Say what to do and a pointer does it (${modKey}+Shift+Space)`}>
          Token burner
        </Button>
        {mode === "replay" && (
          <Button
            size="sm"
            icon={<Square size={12} />}
            disabled={stopped || files.length === 0}
            onClick={() => {
              stop();
              setStopped(true);
            }}
          >
            Stop burning
          </Button>
        )}
      </div>

      {mode === "live" ? (
        <div className="max-h-28 shrink-0 overflow-y-auto">
          <AgentBar live={live} writing={writingNow.map((f) => f.path)} />
        </div>
      ) : (
        <p className="text-sm text-muted">{note ?? `Watching an agent write “${title || "the last commit"}” out again. Nothing is called, nothing is spent, nothing changes.`}</p>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-[14rem_1fr] grid-rows-[minmax(0,1fr)] gap-2">
        <div className={cx("grid min-h-0 min-w-0 gap-2", mode === "live" ? "grid-rows-[minmax(0,3fr)_minmax(0,2fr)]" : "grid-rows-[minmax(0,1fr)]")}>
        <ul aria-label="Files being worked on" className="flex min-w-0 flex-col gap-px overflow-y-auto overflow-x-hidden rounded border border-border bg-surface p-1">
          {list.map((f, i) => {
            const state: FileState = mode === "replay" ? replayState(i) : f.path === playing?.path ? "writing" : pb.queue.includes(f.path) ? "queued" : "done";
            const counts = mode === "replay" ? typedCounts(f, i) : { adds: f.adds, dels: f.dels };
            const { dir, name } = split(f.path);
            const on = f.path === shownPath;
            const at = live.changedAt[f.path];
            const who = mode === "live" ? live.who(f.path) : null;
            return (
              <li key={f.path}>
                <button
                  type="button"
                  aria-current={on || undefined}
                  title={f.path}
                  onClick={() => onFocus(f.path)}
                  className={cx("flex w-full flex-col gap-0.5 rounded px-1.5 py-1 text-left", on ? "bg-selection" : "hover:bg-surface-2")}
                >
                  <span className="flex w-full min-w-0 items-center gap-1.5 text-sm">
                    {mode === "live" && state === "writing" && who ? (
                      <Avatar name={who.name} colour={who.colour} size={14} letters={lettersFor(who.name, who.model, who.subagent)} />
                    ) : (
                      <StateIcon state={state} />
                    )}
                    <FileGlyph name={name} size={13} />
                    <span className="min-w-0 flex-1 truncate">{name}</span>
                    <span className="sr-only">: {mode === "live" && state === "writing" ? `being written by ${who ? describe(who) : "you"}` : STATE_WORDS[state]}</span>
                  </span>
                  <span className="flex w-full min-w-0 items-center gap-1.5 pl-[1.15rem] text-xs">
                    <span className="min-w-0 flex-1 truncate text-faint">{dir || " "}</span>
                    <span className="text-added">+{counts.adds}</span>
                    <span className="text-removed">−{counts.dels}</span>
                  </span>
                  {mode === "live" && at && (
                    <span className="block w-full truncate pl-[1.15rem] text-xs text-muted">
                      {who ? describe(who) : "You"} · {state === "queued" ? "next" : ago(live.now - at)}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
          {list.length === 0 && <li className="px-1.5 py-1 text-sm text-muted">{mode === "replay" ? "Reading the last commit…" : "No changed files."}</li>}
        </ul>
        {mode === "live" && <Activity live={live} onPick={onFocus} />}
        </div>

        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded border border-border bg-surface-2">
          <div className="flex items-center gap-1.5 border-b border-border px-2.5 py-1.5 text-sm">
            {shown ? (
              <>
                <FileGlyph name={split(shown.path).name} size={13} />
                <span className="min-w-0 flex-1 truncate font-mono">{shown.path}</span>
                {mode === "live" && shown.path === playing?.path && (
                  <span className="flex items-center gap-1 text-xs text-accent-text">
                    <PenLine size={12} aria-hidden className="animate-pulse" />
                    {shownWho ? `${describe(shownWho)} is writing this` : "being edited"}
                  </span>
                )}
              </>
            ) : (
              <span className="text-muted">{mode === "replay" ? "Starting up…" : "Waiting for a file to change"}</span>
            )}
          </div>
          <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={body}
            data-live-scroll
            className="selectable min-h-0 flex-1 overflow-y-auto py-1"
            // Scrolling by hand means "let me look": the pane stops following the cursor until asked.
            onWheel={() => setTrail(false)}
            onTouchMove={() => setTrail(false)}
            onPointerDown={(e) => {
              // The scrollbar: a press to the right of the content box.
              const box = e.currentTarget;
              if (e.clientX - box.getBoundingClientRect().left > box.clientWidth) setTrail(false);
            }}
            onKeyDown={(e) => {
              if (["PageUp", "PageDown", "ArrowUp", "ArrowDown", "Home", "End", " "].includes(e.key)) setTrail(false);
            }}
            tabIndex={0}
            aria-label="Code being written"
          >
            {shown && playing && shown.path === playing.path ? (
              <LiveLines
                key={`${playing.path}:${playing.stamp}`}
                lines={shown.lines}
                fresh={live.fresh[shown.path] ?? NONE}
                stamp={playing.stamp}
                speed={speedFor(pb.queue.length)}
                onDone={finished}
                follow={trail}
                name={shownWho ? describe(shownWho) : "You"}
                colour={shownWho?.colour ?? "var(--text-muted)"}
              />
            ) : (
              shown && (
              <Lines
                lines={shown.lines}
                typing={mode === "replay" && shownIndex === cursor.file && !stopped ? { line: cursor.line, ch: cursor.ch } : mode === "replay" && shownIndex > cursor.file ? { line: -1, ch: 0 } : null}
                fresh={mode === "live" && live.hot(shown.path) ? live.fresh[shown.path] : undefined}
                tag={mode === "replay" ? { name: "Agent", colour: "var(--accent)" } : undefined}
              />
              )
            )}
          </div>
          {!trail && shown && playing && shown.path === playing.path && (
            <Button size="sm" variant="primary" className="absolute bottom-2 right-3 shadow-md" icon={<ArrowDown size={12} />} onClick={() => setTrail(true)}>
              Follow the cursor
            </Button>
          )}
          </div>
        </div>
      </div>
    </section>
  );
}
