import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircleCheck, CircleDashed, Flame, PenLine, Square } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { FileGlyph } from "@/components/ui/FileGlyph";
import { Segmented } from "@/components/ui/Segmented";
import { cx } from "@/components/ui/cx";
import { api } from "@/lib/api";
import { useStore } from "@/store/AppStore";
import { ago, type BurnFile, type BurnLine, burnFile, fingerprint, freshLines, tokensFor } from "./burner";

/** Anyone can ask for it; the palette does, and so does the button in Settings. */
export const TOKEN_BURNER_EVENT = "gitpilot:token-burner";
export const burnTokens = () => window.dispatchEvent(new CustomEvent(TOKEN_BURNER_EVENT));

/** Milliseconds a character takes. Agents type unevenly, so this is a range. */
const FAST = 6;
const SLOW = 26;
/** Files replayed from the last commit, at most. */
const REPLAY_FILES = 6;
/** Files watched live, at most. */
const LIVE_FILES = 30;
/** How often the live view looks again even without a change event (auto-refresh may be off). */
const POLL_MS = 2000;
/** A file changed this recently is "being edited now". */
const HOT_MS = 4000;

type Mode = "replay" | "live";
type FileState = "queued" | "writing" | "done";

/** Where the replay is: which file, which line, how much of that line. */
type Cursor = { file: number; line: number; ch: number };

const split = (path: string) => {
  const i = path.lastIndexOf("/");
  return i < 0 ? { dir: "", name: path } : { dir: path.slice(0, i + 1), name: path.slice(i + 1) };
};

function StateIcon({ state }: { state: FileState }) {
  if (state === "done") return <CircleCheck size={13} aria-hidden className="shrink-0 text-success" />;
  if (state === "writing") return <PenLine size={13} aria-hidden className="shrink-0 animate-pulse text-accent-text" />;
  return <CircleDashed size={13} aria-hidden className="shrink-0 text-faint" />;
}

const STATE_WORDS: Record<FileState, string> = { queued: "waiting", writing: "being written", done: "done" };

/** One file's lines, with a gutter and +/− like a diff, the last one still being typed. */
function Lines({ lines, typing, fresh }: { lines: BurnLine[]; typing?: { line: number; ch: number } | null; fresh?: Set<number> }) {
  const shown = typing ? lines.slice(0, typing.line + 1) : lines;
  return (
    <div className="font-mono text-sm leading-relaxed">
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
              {typing && i === typing.line && <span className="ml-px inline-block h-4 w-2 translate-y-0.5 animate-pulse bg-accent" aria-hidden />}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Token burner mode.
 *
 * Two ways to watch an agent work, file by file, the way the newer coding assistants show it: a
 * list of the files being touched, each with its own state and +/− count, and the file in hand
 * written out line by line beside it.
 *
 * - **Replay** types the last commit out again. No model is called, no tokens are spent, and the
 *   repository is not touched -- the lines come from a commit that already happened.
 * - **Live** watches the working tree while an agent (or you) edits it, and shows each file as it
 *   changes, with the lines that just appeared marked. It only reads, exactly as Changes does.
 *
 * Kashish thought this is fun.
 */
export function TokenBurner() {
  const { activeRepo, settings, revision } = useStore();
  const id = activeRepo?.id;
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("replay");
  const [selected, setSelected] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);
  const body = useRef<HTMLDivElement>(null);

  // Replay.
  const [title, setTitle] = useState("");
  const [files, setFiles] = useState<BurnFile[]>([]);
  const [cursor, setCursor] = useState<Cursor>({ file: 0, line: 0, ch: 0 });
  const [stopped, setStopped] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  // Live.
  const [live, setLive] = useState<BurnFile[]>([]);
  const [changedAt, setChangedAt] = useState<Record<string, number>>({});
  const [fresh, setFresh] = useState<Record<string, Set<number>>>({});
  const [liveTokens, setLiveTokens] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const prints = useRef<Record<string, { print: string; lines: BurnLine[] }>>({});

  const stop = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);

  useEffect(() => {
    const onAsk = () => setOpen(true);
    window.addEventListener(TOKEN_BURNER_EVENT, onAsk);
    return () => window.removeEventListener(TOKEN_BURNER_EVENT, onAsk);
  }, []);

  // What to replay: whatever the last commit actually changed. Nothing is generated.
  useEffect(() => {
    if (!open || id == null || mode !== "replay") return;
    let alive = true;
    setFiles([]);
    setNote(null);
    setCursor({ file: 0, line: 0, ch: 0 });
    setStopped(false);
    setFollow(true);
    void (async () => {
      try {
        const page = await api.log(id, { rev: null, skip: 0, limit: 1, search: null, path: null });
        const head = page.commits[0];
        if (!head) {
          if (alive) setNote("There are no commits yet. Burning tokens on an empty repository instead.");
          return;
        }
        const detail = await api.commitGet(id, head.hash);
        if (!alive) return;
        setTitle(head.subject);
        const out: BurnFile[] = [];
        for (const f of detail.files.filter((x) => !x.binary).slice(0, REPLAY_FILES)) {
          const diff = await api.commitDiffFile(id, head.hash, f.path, f.origPath);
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
  }, [open, id, mode]);

  // The typing itself: a few characters at a time, at an uneven pace, file after file.
  useEffect(() => {
    if (!open || mode !== "replay" || stopped || files.length === 0) return;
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
    // It pauses at the end of a line, and longer between files, as if thinking.
    const endOfLine = !!line && cursor.ch >= line.text.length - 1;
    const delay = cursor.line === 0 && cursor.ch === 0 ? 450 : endOfLine ? 140 : FAST + Math.random() * (SLOW - FAST);
    timer.current = window.setTimeout(tick, delay);
    return stop;
  }, [open, mode, stopped, files, cursor, stop]);

  // Live: read the working tree's changes, and notice which files moved since last time.
  const look = useCallback(async () => {
    if (id == null) return;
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
      for (const f of [...byPath.values()].slice(0, LIVE_FILES)) {
        try {
          const diff = await api.diffFile(id, f.path, f.area, f.origPath);
          if (!diff.binary) out.push(burnFile(f.path, diff));
        } catch {
          // A file that vanished between the two reads is simply not shown this time.
        }
      }
      const t = Date.now();
      const changed: Record<string, number> = {};
      const newFresh: Record<string, Set<number>> = {};
      let spent = 0;
      for (const f of out) {
        const print = fingerprint(f);
        const before = prints.current[f.path];
        if (before && before.print !== print) {
          changed[f.path] = t;
          const n = freshLines(before.lines, f.lines);
          newFresh[f.path] = n;
          n.forEach((i) => (spent += f.lines[i]?.text.length ?? 0));
        }
        prints.current[f.path] = { print, lines: f.lines };
      }
      setLive(out);
      if (Object.keys(changed).length > 0) {
        setChangedAt((c) => ({ ...c, ...changed }));
        setFresh((c) => ({ ...c, ...newFresh }));
        setLiveTokens((n) => n + tokensFor(spent));
        const latest = Object.entries(changed).sort((a, b) => b[1] - a[1])[0]?.[0];
        if (latest) setSelected((s) => (follow ? latest : s));
      }
    } catch {
      // Status failing is shown everywhere else in the app; here it just means "no news".
    }
  }, [id, follow]);

  useEffect(() => {
    if (!open || mode !== "live") return;
    void look();
  }, [open, mode, revision, look]);

  useEffect(() => {
    if (!open || mode !== "live") return;
    const t = window.setInterval(() => {
      setNow(Date.now());
      void look();
    }, POLL_MS);
    return () => window.clearInterval(t);
  }, [open, mode, look]);

  // Starting to watch: today's changes are the baseline, not news.
  useEffect(() => {
    if (mode !== "live") return;
    prints.current = {};
    setChangedAt({});
    setFresh({});
    setLiveTokens(0);
    setSelected(null);
    setFollow(true);
  }, [mode, id]);

  // Replay's state per file, and the token count so far.
  const replayState = (i: number): FileState => (i < cursor.file || (stopped && i === cursor.file) ? "done" : i === cursor.file && !stopped ? "writing" : "queued");
  const replayTokens = useMemo(() => {
    let chars = 0;
    files.forEach((f, i) => {
      if (i < cursor.file) chars += f.lines.reduce((n, l) => n + l.text.length + 1, 0);
      else if (i === cursor.file) chars += f.lines.slice(0, cursor.line).reduce((n, l) => n + l.text.length + 1, 0) + cursor.ch;
    });
    return tokensFor(chars);
  }, [files, cursor]);
  /** + and − so far in a replayed file, counted as they are typed. */
  const typedCounts = (f: BurnFile, i: number) => {
    const upto = i < cursor.file || replayState(i) === "done" ? f.lines.length : i === cursor.file ? cursor.line + 1 : 0;
    const part = f.lines.slice(0, upto);
    return { adds: part.filter((l) => l.kind === "add").length, dels: part.filter((l) => l.kind === "del").length };
  };

  // Keep the line being written in view.
  useEffect(() => {
    if (follow && mode === "replay" && body.current) body.current.scrollTop = body.current.scrollHeight;
  }, [cursor, follow, mode]);

  if (!settings?.tokenBurner) return null;

  const list = mode === "replay" ? files : [...live].sort((a, b) => (changedAt[b.path] ?? 0) - (changedAt[a.path] ?? 0));
  const shownPath = (mode === "replay" ? (follow ? files[cursor.file]?.path : selected ?? files[cursor.file]?.path) : selected ?? list[0]?.path) ?? null;
  const shownIndex = list.findIndex((f) => f.path === shownPath);
  const shown = list[shownIndex];
  const done = mode === "replay" ? stopped : false;
  const tokens = mode === "replay" ? replayTokens : liveTokens;
  const hot = (p: string) => now - (changedAt[p] ?? 0) < HOT_MS;
  const editingNow = live.filter((f) => hot(f.path)).length;

  const summary =
    mode === "replay"
      ? files.length > 0
        ? `${Math.min(cursor.file + (stopped ? 1 : 0), files.length)} of ${files.length} files written`
        : ""
      : live.length === 0
        ? "Nothing is changed yet. Start your agent and its files appear here as it writes them."
        : `${live.length} changed ${live.length === 1 ? "file" : "files"}${editingNow > 0 ? ` · ${editingNow} being edited now` : ""}`;

  return (
    <Dialog
      open={open}
      onClose={() => {
        stop();
        setOpen(false);
      }}
      width={960}
      title="Token burner"
      description={
        mode === "replay"
          ? `Watching an agent write “${title || "the last commit"}” out again. Nothing is being called, nothing is being spent, and nothing in your repository changes.`
          : "Following the files in your working tree as they change — an agent at work, or you. GitPilot only reads them."
      }
      footer={
        <>
          {mode === "replay" && (
            <Button
              icon={<Square size={13} />}
              onClick={() => {
                stop();
                setStopped(true);
              }}
              disabled={done || files.length === 0}
            >
              Stop burning
            </Button>
          )}
          <Button
            variant="primary"
            autoFocus
            onClick={() => {
              stop();
              setOpen(false);
            }}
          >
            Close
          </Button>
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-3 pb-2">
        <Segmented<Mode>
          label="What to watch"
          size="sm"
          value={mode}
          onChange={(m) => {
            stop();
            setMode(m);
            setSelected(null);
          }}
          options={[
            { value: "replay", label: "Replay the last commit" },
            { value: "live", label: "Watch live" },
          ]}
        />
        <span className="flex items-center gap-1.5 text-sm text-muted" aria-live="polite">
          <Flame size={14} className={cx("shrink-0", done || (mode === "live" && editingNow === 0) ? "text-muted" : "text-conflict")} aria-hidden />
          {tokens.toLocaleString()} tokens burned{done ? " · finished" : ""}
          {summary && <span className="text-faint">· {summary}</span>}
        </span>
        {!follow && (
          <Button size="sm" variant="ghost" onClick={() => setFollow(true)}>
            Follow the agent
          </Button>
        )}
      </div>

      {note && mode === "replay" && <p className="pb-2 text-sm text-muted">{note}</p>}

      <div className="grid h-[26rem] grid-cols-[15rem_1fr] gap-2">
        <ul aria-label="Files" className="flex flex-col gap-px overflow-y-auto rounded border border-border bg-surface p-1">
          {list.map((f, i) => {
            const state: FileState = mode === "replay" ? replayState(i) : hot(f.path) ? "writing" : "done";
            const counts = mode === "replay" ? typedCounts(f, i) : { adds: f.adds, dels: f.dels };
            const { dir, name } = split(f.path);
            const on = f.path === shownPath;
            return (
              <li key={f.path}>
                <button
                  type="button"
                  aria-current={on || undefined}
                  title={f.path}
                  onClick={() => {
                    setSelected(f.path);
                    setFollow(false);
                  }}
                  className={cx("flex w-full flex-col gap-0.5 rounded px-1.5 py-1 text-left", on ? "bg-selection" : "hover:bg-surface-2")}
                >
                  <span className="flex w-full min-w-0 items-center gap-1.5 text-sm">
                    <StateIcon state={state} />
                    <FileGlyph name={name} size={13} />
                    <span className="min-w-0 flex-1 truncate">{name}</span>
                    <span className="sr-only">: {mode === "live" && state === "writing" ? "being edited now" : STATE_WORDS[state]}</span>
                  </span>
                  <span className="flex w-full min-w-0 items-center gap-1.5 pl-[1.15rem] text-xs">
                    <span className="min-w-0 flex-1 truncate text-faint">{dir || " "}</span>
                    <span className="text-added">+{counts.adds}</span>
                    <span className="text-removed">−{counts.dels}</span>
                  </span>
                  {mode === "live" && changedAt[f.path] && <span className="pl-[1.15rem] text-xs text-muted">changed {ago(now - changedAt[f.path]!)}</span>}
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
                {mode === "live" && hot(shown.path) && <span className="text-xs text-accent-text">being edited</span>}
              </>
            ) : (
              <span className="text-muted">{mode === "replay" ? "Starting up…" : "Waiting for a file to change"}</span>
            )}
          </div>
          <div ref={body} className="selectable min-h-0 flex-1 overflow-y-auto py-1">
            {shown && (
              <Lines
                lines={shown.lines}
                typing={mode === "replay" && shownIndex === cursor.file && !stopped ? { line: cursor.line, ch: cursor.ch } : mode === "replay" && shownIndex > cursor.file ? { line: -1, ch: 0 } : null}
                fresh={mode === "live" && hot(shown.path) ? fresh[shown.path] : undefined}
              />
            )}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
