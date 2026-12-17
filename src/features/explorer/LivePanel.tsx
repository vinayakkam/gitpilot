import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircleCheck, CircleDashed, Flame, PenLine, Square, User } from "lucide-react";
import type { RunningAgent } from "@/bindings/RunningAgent";
import { Button } from "@/components/ui/Button";
import { FileGlyph } from "@/components/ui/FileGlyph";
import { Segmented } from "@/components/ui/Segmented";
import { cx } from "@/components/ui/cx";
import { api } from "@/lib/api";
import { ago, type BurnFile, type BurnLine, burnFile, tokensFor } from "@/features/fun/burner";
import { agentColour, agentFor, initials, type LiveWatch } from "./useLiveWatch";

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

const STATE_WORDS: Record<FileState, string> = { queued: "waiting", writing: "being written", done: "done" };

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
export function Avatar({ name, colour, size = 18, ring }: { name: string; colour: string; size?: number; ring?: boolean }) {
  return (
    <span
      title={name}
      aria-hidden
      className={cx("inline-flex shrink-0 items-center justify-center rounded-full font-sans font-semibold text-on-accent", ring && "ring-2 ring-offset-1 ring-offset-surface")}
      style={{ background: colour, width: size, height: size, fontSize: Math.round(size * 0.45), ["--tw-ring-color" as string]: colour }}
    >
      {initials(name)}
    </span>
  );
}

/** How fast a live line is typed: characters per tick, and the pause at the end of a line. */
const LIVE_TICK = 14;
const LIVE_LINE_PAUSE = 160;

/**
 * A file's change with the lines that just arrived typed out one by one, under the writer's
 * cursor -- the way a shared spreadsheet shows someone else filling a row in. Lines that were
 * already there are shown at once; each new one keeps a bar in its writer's colour.
 */
function LiveLines({ lines, fresh, stamp, name, colour }: { lines: BurnLine[]; fresh: Set<number>; stamp: number; name: string; colour: string }) {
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
        const ch = typed + 1 + Math.floor(Math.random() * 3);
        setPos(ch < text.length && lines[i]?.kind === "add" ? { k, ch, stamp } : { k: k + 1, ch: 0, stamp });
      },
      typed >= text.length - 1 ? LIVE_LINE_PAUSE : LIVE_TICK,
    );
    return () => window.clearTimeout(t);
  }, [k, typed, done, order, lines, stamp]);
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
function AgentBar({ agents, known, now, writing }: { agents: RunningAgent[]; known: boolean; now: number; writing: string[] }) {
  if (!known) return <p className="text-sm text-muted">Looking for coding agents in this repository…</p>;
  if (agents.length === 0)
    return (
      <p className="flex items-center gap-1.5 text-sm text-muted">
        <User size={14} aria-hidden className="shrink-0" />
        No coding agent is running in this repository, so changes here are yours.
      </p>
    );
  return (
    <ul aria-label="Coding agents at work here" className="flex flex-wrap gap-1.5">
      {agents.map((a) => {
        const mine = writing.filter((p) => agentFor(p, agents)?.pid === a.pid);
        return (
          <li key={a.pid} className="flex items-center gap-1.5 rounded-full border border-border bg-surface-2 py-0.5 pl-0.5 pr-2.5 text-sm" title={`Process ${a.pid}`}>
            <Avatar name={a.name} colour={agentColour(a, agents)} ring={mine.length > 0} />
            <span className="font-medium">{a.name}</span>
            <span className="text-muted">
              {mine.length > 0 ? `writing ${mine.map((p) => split(p).name).join(", ")}` : "running"}
              {a.folder ? ` in ${a.folder}/` : ""} · started {ago(now - a.started * 1000)}
            </span>
          </li>
        );
      })}
    </ul>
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

  const list = mode === "replay" ? files : [...live.files].sort((a, b) => (live.changedAt[b.path] ?? 0) - (live.changedAt[a.path] ?? 0));
  // Follow the agent unless a file was picked: the one being written now, else the latest.
  const followed = mode === "replay" ? files[cursor.file]?.path : (live.latest ?? list[0]?.path);
  const shownPath = (focus && list.some((f) => f.path === focus) ? focus : followed) ?? null;
  const shownIndex = list.findIndex((f) => f.path === shownPath);
  const shown = list[shownIndex];
  const writingNow = live.files.filter((f) => live.hot(f.path));
  const tokens = mode === "replay" ? replayTokens : live.tokens;

  const summary =
    mode === "replay"
      ? files.length > 0
        ? `${Math.min(cursor.file + (stopped ? 1 : 0), files.length)} of ${files.length} files written`
        : ""
      : live.files.length === 0
        ? "Nothing is changed yet. Start your agent and its files appear here as it writes them."
        : `${live.files.length} changed ${live.files.length === 1 ? "file" : "files"}${writingNow.length > 0 ? ` · ${writingNow.length} being written now` : ""}`;

  return (
    <section aria-label="Live" className="flex h-full min-h-0 flex-col gap-2 p-3">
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
          <Flame size={14} className={cx("shrink-0", (mode === "replay" ? stopped : writingNow.length === 0) ? "text-muted" : "text-conflict")} aria-hidden />
          {tokens.toLocaleString()} tokens burned
          {summary && <span className="text-faint">· {summary}</span>}
        </span>
        <span className="flex-1" />
        {focus && (
          <Button size="sm" variant="ghost" onClick={() => onFocus(null)}>
            Follow the agent
          </Button>
        )}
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
        <AgentBar agents={live.agents} known={live.agentsKnown} now={live.now} writing={writingNow.map((f) => f.path)} />
      ) : (
        <p className="text-sm text-muted">{note ?? `Watching an agent write “${title || "the last commit"}” out again. Nothing is called, nothing is spent, nothing changes.`}</p>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-[14rem_1fr] gap-2">
        <ul aria-label="Files being worked on" className="flex flex-col gap-px overflow-y-auto rounded border border-border bg-surface p-1">
          {list.map((f, i) => {
            const state: FileState = mode === "replay" ? replayState(i) : live.hot(f.path) ? "writing" : "done";
            const counts = mode === "replay" ? typedCounts(f, i) : { adds: f.adds, dels: f.dels };
            const { dir, name } = split(f.path);
            const on = f.path === shownPath;
            const at = live.changedAt[f.path];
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
                    {mode === "live" && state === "writing" && live.agents.length > 0 ? (
                      <Avatar name={agentFor(f.path, live.agents)!.name} colour={agentColour(agentFor(f.path, live.agents), live.agents)} size={14} />
                    ) : (
                      <StateIcon state={state} />
                    )}
                    <FileGlyph name={name} size={13} />
                    <span className="min-w-0 flex-1 truncate">{name}</span>
                    <span className="sr-only">: {mode === "live" && state === "writing" ? `being written by ${agentFor(f.path, live.agents)?.name ?? "you"}` : STATE_WORDS[state]}</span>
                  </span>
                  <span className="flex w-full min-w-0 items-center gap-1.5 pl-[1.15rem] text-xs">
                    <span className="min-w-0 flex-1 truncate text-faint">{dir || " "}</span>
                    <span className="text-added">+{counts.adds}</span>
                    <span className="text-removed">−{counts.dels}</span>
                  </span>
                  {mode === "live" && at && (
                    <span className="pl-[1.15rem] text-xs text-muted">
                      {agentFor(f.path, live.agents)?.name ?? "You"} · {ago(live.now - at)}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
          {list.length === 0 && <li className="px-1.5 py-1 text-sm text-muted">{mode === "replay" ? "Reading the last commit…" : "No changed files."}</li>}
        </ul>

        <div className="flex min-w-0 flex-col rounded border border-border bg-surface-2">
          <div className="flex items-center gap-1.5 border-b border-border px-2.5 py-1.5 text-sm">
            {shown ? (
              <>
                <FileGlyph name={split(shown.path).name} size={13} />
                <span className="min-w-0 flex-1 truncate font-mono">{shown.path}</span>
                {mode === "live" && live.hot(shown.path) && (
                  <span className="flex items-center gap-1 text-xs text-accent-text">
                    <PenLine size={12} aria-hidden className="animate-pulse" />
                    {live.agents.length === 0 ? "being edited" : `${agentFor(shown.path, live.agents)!.name} is writing this`}
                  </span>
                )}
              </>
            ) : (
              <span className="text-muted">{mode === "replay" ? "Starting up…" : "Waiting for a file to change"}</span>
            )}
          </div>
          <div ref={body} className="selectable min-h-0 flex-1 overflow-y-auto py-1">
            {shown && mode === "live" && live.hot(shown.path) && live.fresh[shown.path] ? (
              <LiveLines
                lines={shown.lines}
                fresh={live.fresh[shown.path]!}
                stamp={live.changedAt[shown.path] ?? 0}
                name={agentFor(shown.path, live.agents)?.name ?? "You"}
                colour={agentColour(agentFor(shown.path, live.agents), live.agents)}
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
        </div>
      </div>
    </section>
  );
}
