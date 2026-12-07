import { useCallback, useEffect, useRef, useState } from "react";
import { Flame, Square } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { cx } from "@/components/ui/cx";
import { api } from "@/lib/api";
import { useStore } from "@/store/AppStore";

/** Anyone can ask for it; the palette does, and so does the button in Settings. */
export const TOKEN_BURNER_EVENT = "gitpilot:token-burner";
export const burnTokens = () => window.dispatchEvent(new CustomEvent(TOKEN_BURNER_EVENT));

/** Milliseconds a character takes. Agents type unevenly, so this is a range. */
const FAST = 6;
const SLOW = 26;
/** Roughly four characters to a token, which is close enough for a counter nobody is billed for. */
const PER_TOKEN = 4;

/**
 * Token burner mode.
 *
 * It does nothing. It types the last commit out again, line by line, with a cursor and a counter,
 * the way an agent looks when it is working, and then it stops. No model is called, no tokens are
 * spent, and the repository is not touched -- the lines come from a commit that already happened.
 *
 * Kashish thought this is fun.
 */
export function TokenBurner() {
  const { activeRepo, settings } = useStore();
  const id = activeRepo?.id;
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [tokens, setTokens] = useState(0);
  const [done, setDone] = useState(false);
  const [title, setTitle] = useState("");
  const timer = useRef<number | null>(null);
  const body = useRef<HTMLDivElement>(null);

  const stop = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);

  useEffect(() => {
    const onAsk = () => setOpen(true);
    window.addEventListener(TOKEN_BURNER_EVENT, onAsk);
    return () => window.removeEventListener(TOKEN_BURNER_EVENT, onAsk);
  }, []);

  // What to type: whatever the last commit actually added. Nothing is generated.
  useEffect(() => {
    if (!open || id == null) return;
    let live = true;
    setLines([]);
    setTyped("");
    setTokens(0);
    setDone(false);
    void (async () => {
      try {
        const page = await api.log(id, { rev: null, skip: 0, limit: 1, search: null, path: null });
        const head = page.commits[0];
        if (!head) return;
        const detail = await api.commitGet(id, head.hash);
        if (!live) return;
        setTitle(head.subject);
        const out: string[] = [];
        for (const f of detail.files.slice(0, 4)) {
          if (f.binary) continue;
          const diff = await api.commitDiffFile(id, head.hash, f.path, f.origPath);
          if (!live) return;
          out.push(`// ${f.path}`);
          for (const h of diff.hunks) {
            for (const l of h.lines) {
              if (l.kind === "add") out.push(l.content);
            }
          }
          if (out.length > 400) break;
        }
        if (live) setLines(out.length > 0 ? out : ["// Nothing was added in the last commit.", "// Burning tokens on an empty file instead.", ""]);
      } catch {
        if (live) setLines(["// Couldn't read the last commit.", "// Burning tokens on this apology instead.", ""]);
      }
    })();
    return () => {
      live = false;
    };
  }, [open, id]);

  // The typing itself: one character at a time, at an uneven pace.
  useEffect(() => {
    if (!open || lines.length === 0) return;
    const all = lines.join("\n");
    let i = 0;
    const tick = () => {
      // A few characters per tick, so a long file still finishes this evening.
      i = Math.min(all.length, i + 1 + Math.floor(Math.random() * 3));
      setTyped(all.slice(0, i));
      setTokens(Math.round(i / PER_TOKEN));
      if (body.current) body.current.scrollTop = body.current.scrollHeight;
      if (i >= all.length) {
        setDone(true);
        return;
      }
      // It pauses at the end of a line, the way they do, as if thinking.
      const atNewline = all[i - 1] === "\n";
      timer.current = window.setTimeout(tick, atNewline ? 180 : FAST + Math.random() * (SLOW - FAST));
    };
    timer.current = window.setTimeout(tick, 350);
    return stop;
  }, [open, lines, stop]);

  if (!settings?.tokenBurner) return null;

  return (
    <Dialog
      open={open}
      onClose={() => {
        stop();
        setOpen(false);
      }}
      width={720}
      title="Token burner"
      description={`Watching an agent write “${title || "the last commit"}” out again. Nothing is being called, nothing is being spent, and nothing in your repository changes.`}
      footer={
        <>
          <Button
            icon={<Square size={13} />}
            onClick={() => {
              stop();
              setDone(true);
            }}
            disabled={done}
          >
            Stop burning
          </Button>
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
      <div className="flex items-center gap-2 pb-2 text-sm text-muted">
        <Flame size={14} className={cx("shrink-0", done ? "text-muted" : "text-conflict")} aria-hidden />
        <span aria-live="polite">
          {tokens.toLocaleString()} tokens burned{done ? " · finished" : "…"}
        </span>
      </div>
      <div
        ref={body}
        className="selectable max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded border border-border bg-surface-2 px-3 py-2 font-mono text-sm leading-relaxed"
      >
        {typed}
        {!done && <span className="ml-px inline-block h-4 w-2 translate-y-0.5 animate-pulse bg-accent" aria-hidden />}
      </div>
    </Dialog>
  );
}
