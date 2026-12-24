import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, Check, CircleDashed, CircleX, Hand, Mic, MousePointer2, Pause, Play, Square, X } from "lucide-react";
import type { BurnerStep } from "@/bindings/BurnerStep";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { IconButton } from "@/components/ui/IconButton";
import { Spinner } from "@/components/ui/Spinner";
import { burnTokens } from "@/features/fun/burnTokens";
import { api } from "@/lib/api";
import { toAppError } from "@/lib/errors";
import { hasMod, isWindows, modKey } from "@/lib/platform";
import { useStore } from "@/store/AppStore";
import { byHand } from "./hand";
import { ASK_EVENT } from "./openTokenBurner";
import { type Host, Missed, Stopped, fly } from "./pilot";
import { describe, read } from "./read";

type StepState = "waiting" | "flying" | "done" | "failed" | "stopped";
interface Leg {
  step: BurnerStep;
  state: StepState;
  note?: string;
}
/** idle: nothing to do · thinking: the AI is reading · review: a question here · yours: a dialog. */
type Phase = "idle" | "thinking" | "flying" | "paused" | "review" | "yours";
interface Review {
  question: string;
  detail: string | null;
  yes: string;
  answer: (yes: boolean) => void;
}
/** One flight: its remaining steps can grow ("then push"), and it can be paused or stopped. */
interface Flight {
  legs: Leg[];
  repoId: number;
  stopped: boolean;
  paused: boolean;
  over: Promise<void>;
}
interface Pointer {
  x: number;
  y: number;
  words: string;
  /** In the air (under its canopy) or on the target. */
  air: boolean;
  ms: number;
  /** What it landed on; the ring and the pointer stay with it when the page moves. */
  target: Element | null;
  presses: number;
}

/** After this long without a new word, what was dictated counts as said. */
const SAID_MS = 1600;
/** Escape twice within this stops. */
const TWICE_MS = 1000;

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
const reduced = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const STATE_WORDS: Record<StepState, string> = { waiting: "next", flying: "doing this now", done: "done", failed: "didn't work", stopped: "not done" };

function LegIcon({ state }: { state: StepState }) {
  if (state === "done") return <Check size={13} aria-hidden className="shrink-0 text-success" />;
  if (state === "failed") return <CircleX size={13} aria-hidden className="shrink-0 text-danger" />;
  if (state === "flying") return <MousePointer2 size={13} aria-hidden className="shrink-0 text-accent-text" />;
  if (state === "stopped") return <Square size={11} aria-hidden className="mx-px shrink-0 text-faint" />;
  return <CircleDashed size={13} aria-hidden className="shrink-0 text-faint" />;
}

/** Where on an element the pointer goes: its middle, or near the start of something very wide. */
const spot = (r: DOMRect) => ({ x: r.left + Math.min(r.width / 2, 120), y: r.top + r.height / 2 });

/** An element's box, followed frame by frame while the pointer is on it. */
function useBox(el: Element | null): DOMRect | null {
  const [box, setBox] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (!el) return setBox(null);
    let frame = 0;
    const look = () => {
      const r = el.isConnected ? el.getBoundingClientRect() : null;
      setBox((b) => (b && r && b.x === r.x && b.y === r.y && b.width === r.width && b.height === r.height ? b : r));
      frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [el]);
  return box;
}

/** The pointer, its flag, and the ring round what it is over. Drawn above everything, dialogs too. */
function FlyingPointer({ at }: { at: Pointer }) {
  const ref = useRef<HTMLDivElement>(null);
  const box = useBox(at.air ? null : at.target);
  const { x, y } = box ? spot(box) : at;
  // A dialog that opened since is above us in the top layer; showing the popover again puts the
  // pointer back on top. Older webviews have no popovers: there it flies under dialogs instead.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof el.showPopover !== "function") return;
    if (el.matches(":popover-open")) el.hidePopover();
    el.showPopover();
  }, [at.x, at.y, at.target]);
  // Near the right edge the flag hangs to the left, so its words stay on screen.
  const flip = x > window.innerWidth - 220;
  return (
    <div ref={ref} popover="manual" className="gp-burner z-[99]" aria-hidden data-testid="token-burner-pointer">
      {box && (
        <div className="absolute rounded border-2 border-accent" style={{ left: box.x - 3, top: box.y - 3, width: box.width + 6, height: box.height + 6 }} />
      )}
      <div className="absolute left-0 top-0" style={{ transform: `translate(${x}px, ${y}px)`, transition: `transform ${at.ms}ms cubic-bezier(0.3, 0.1, 0.2, 1)` }}>
        {at.presses > 0 && !at.air && <span key={at.presses} className="gp-touchdown absolute -left-4 -top-4 block h-8 w-8 rounded-full bg-accent" />}
        {/* The canopy: open on the way down, folded once landed. */}
        <svg
          width="40"
          height="44"
          viewBox="0 0 40 44"
          className="absolute -left-3 -top-10 origin-bottom"
          style={{ transform: at.air ? "scale(1)" : "scale(0.1)", opacity: at.air ? 1 : 0, transition: "transform 180ms ease-out, opacity 180ms ease-out" }}
        >
          <path d="M3 17 18 42 M13.5 15 18 42 M26.5 15 18 42 M37 17 18 42" stroke="var(--text-muted)" strokeWidth="1" fill="none" />
          <path d="M2 18C2 7 10 1 20 1s18 6 18 17c-3-3-8-3-11.500 0-3-3-10-3-13 0C10 15 5 15 2 18Z" fill="var(--fun-sun)" stroke="var(--fun-ink)" strokeWidth="1.200" />
          <path d="M13.500 18C13.500 9 16 3 20 1c4 2 6.500 8 6.500 17-3-3-10-3-13 0Z" fill="var(--accent)" stroke="var(--fun-ink)" strokeWidth="1.200" />
        </svg>
        <svg width="20" height="22" viewBox="0 0 20 22" className="absolute -left-0.5 -top-0.5">
          <path d="M2 1.500v16l4.300-4 2.900 6.700 3-1.300-2.900-6.500h6Z" fill="var(--accent)" stroke="var(--on-accent)" strokeWidth="1.500" strokeLinejoin="round" />
        </svg>
        <span className={cx("absolute top-5 max-w-52 truncate rounded-sm bg-accent px-1.5 text-xs font-medium leading-5 text-on-accent", flip ? "right-0" : "left-4")}>{at.words}</span>
      </div>
    </div>
  );
}

/**
 * Token burner, asked to do things: say (or type) what you want, and a pointer flies to
 * GitPilot's own controls and does it. What it can do is a fixed list (`BurnerStep`); it asks before
 * a commit, a pull or a push; and touching anything yourself pauses it.
 *
 * `pace` scales the animation's timing; tests use 0.
 */
export function TokenBurner({ pace = 1 }: { pace?: number }) {
  const store = useStore();
  const { settings, activeRepo, status, revision } = store;
  const allowed = !!settings?.tokenBurner;
  const aiOn = !!settings?.ai.enabled && settings.ai.privacyAcknowledged;
  const id = activeRepo?.id;

  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [legs, setLegs] = useState<Leg[]>([]);
  const [says, setSays] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [pointer, setPointer] = useState<Pointer | null>(null);
  const [talking, setTalking] = useState(false);
  const [tokens, setTokens] = useState(0);
  const [branches, setBranches] = useState<string[]>([]);

  const bar = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const flight = useRef<Flight | null>(null);
  const reviewRef = useRef<Review | null>(null);
  reviewRef.current = review;
  const phaseRef = useRef<Phase>(phase);
  const enter = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);
  /** What the pointer is on, or flying to. */
  const over = useRef<Element | null>(null);
  /** Goes up with every instruction, so an AI answer to an earlier one is thrown away. */
  const asked = useRef(0);

  // What the pilot reads is always the latest render's state, never the one it took off with.
  const latest = useRef(store);
  latest.current = store;
  const aiRef = useRef(aiOn);
  aiRef.current = aiOn;

  useEffect(() => {
    if (!open || id == null) return;
    let live = true;
    api.branches(id).then(
      (b) => live && setBranches(b.filter((x) => !x.isRemote).map((x) => x.name)),
      () => live && setBranches([]),
    );
    return () => {
      live = false;
    };
  }, [open, id, revision]);

  const stop = useCallback(() => {
    asked.current++;
    const f = flight.current;
    if (f) {
      f.stopped = true;
      f.paused = false;
    } else if (phaseRef.current === "thinking") enter("idle");
    reviewRef.current?.answer(false);
  }, [enter]);

  const setPaused = useCallback(
    (p: boolean) => {
      const f = flight.current;
      if (!f || f.stopped || f.paused === p) return;
      f.paused = p;
      enter(p ? "paused" : "flying");
    },
    [enter],
  );

  const close = useCallback(() => {
    stop();
    setOpen(false);
    setTalking(false);
    setText("");
    setSays(null);
    setLegs([]);
    setPointer(null);
  }, [stop]);

  // Opened from the Live tab, the palette, Settings or the shortcut -- while the mode is on.
  useEffect(() => {
    if (!allowed) {
      close();
      return;
    }
    const show = () => {
      setOpen(true);
      window.setTimeout(() => input.current?.focus(), 0);
    };
    const onKey = (e: KeyboardEvent) => {
      if (hasMod(e) && e.shiftKey && e.code === "Space") {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener(ASK_EVENT, show);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener(ASK_EVENT, show);
      window.removeEventListener("keydown", onKey);
    };
  }, [allowed, close]);

  // Gone from the page: nothing may go on pressing buttons.
  useEffect(() => () => {
    if (flight.current) flight.current.stopped = true;
  }, []);

  // Your hand always wins: a real press or key anywhere else pauses the flight. The pilot's own
  // clicks aren't trusted events, so it never pauses itself.
  const esc = useRef(0);
  useEffect(() => {
    if (!open) return;
    const mine = (e: Event) => bar.current?.contains(e.target as Node) ?? false;
    const onPress = (e: Event) => {
      if (byHand(e) && !mine(e) && phaseRef.current === "flying") setPaused(true);
    };
    const onKey = (e: KeyboardEvent) => {
      if (!byHand(e)) return;
      if (e.key === "Escape") {
        const twice = e.timeStamp - esc.current < TWICE_MS;
        esc.current = e.timeStamp;
        if (flight.current && twice) return stop();
        if (phaseRef.current === "flying") setPaused(true);
        return;
      }
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;
      onPress(e);
    };
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, setPaused, stop]);

  // Notifications share this corner: they sit above the bar while it is open.
  useEffect(() => {
    const el = bar.current;
    const root = document.documentElement;
    if (!open || !el || typeof ResizeObserver !== "function") return;
    const ro = new ResizeObserver(() => root.style.setProperty("--toast-bottom", `${el.offsetHeight + 28}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty("--toast-bottom");
    };
  }, [open]);

  const host = useCallback(
    (f: Flight): Host => {
      const speed = reduced() ? 0.3 * pace : pace;
      const checkpoint = async () => {
        for (;;) {
          if (f.stopped) throw new Stopped();
          if (latest.current.activeRepo?.id !== f.repoId) throw new Missed("Another repository was opened, so the rest was left.");
          if (!f.paused) return;
          await sleep(60);
        }
      };
      return {
        now: () => {
          const s = latest.current;
          return {
            repoId: s.activeRepo?.id ?? null,
            page: s.page,
            section: s.section,
            status: s.status,
            statusLoading: s.statusLoading,
            busy: s.busy,
            lastError: s.toasts.reduce((m, t) => (t.tone === "error" ? Math.max(m, t.id) : m), 0),
            revision: s.revision,
            ai: aiRef.current,
          };
        },
        go: (s) => latest.current.setSection(s),
        watch: () => burnTokens(latest.current.setSection),
        checkpoint,
        typing: 16 * speed,
        tick: pace === 0 ? 1 : 50,
        point: async (el, words) => {
          el.scrollIntoView?.({ block: "nearest" });
          const place = () => spot(el.getBoundingClientRect());
          // Already there, as when it waited on this button for an answer.
          if (over.current === el) return setPointer((p) => p && { ...p, words });
          over.current = el;
          const from = bar.current?.getBoundingClientRect();
          const start = { x: (from?.left ?? 0) + 20, y: from?.top ?? 0 };
          // First jump: it leaves from the bar.
          setPointer((p) => p ?? { ...start, words, air: true, ms: 0, target: null, presses: 0 });
          await sleep(30 * speed);
          const ms = 620 * speed;
          setPointer((p) => ({ ...place(), words, air: true, ms, target: null, presses: p?.presses ?? 0 }));
          await sleep(ms);
          setPointer((p) => ({ ...place(), words, air: false, ms: 80, target: el, presses: p?.presses ?? 0 }));
          await sleep(200 * speed);
        },
        press: async () => {
          setPointer((p) => p && { ...p, presses: p.presses + 1 });
          await sleep(180 * speed);
        },
        review: (question, detail, yes) =>
          new Promise<boolean>((resolve) => {
            enter("review");
            setReview({
              question,
              detail,
              yes,
              answer: (ok) => {
                setReview(null);
                reviewRef.current = null;
                if (!f.stopped) enter("flying");
                resolve(ok);
              },
            });
          }),
        yourTurn: (on) => {
          if (!f.stopped && !f.paused) enter(on ? "yours" : "flying");
        },
      };
    },
    [enter, pace],
  );

  const takeOff = useCallback(
    (steps: BurnerStep[]) => {
      const repoId = latest.current.activeRepo?.id;
      if (repoId == null) return;
      const f: Flight = { legs: steps.map((step) => ({ step, state: "waiting" })), repoId, stopped: false, paused: false, over: Promise.resolve() };
      flight.current = f;
      const show = () => setLegs(f.legs.map((l) => ({ ...l })));
      show();
      setSays(null);
      enter("flying");
      f.over = (async () => {
        const h = host(f);
        let end = "Done.";
        // By index: "then push" adds legs while this runs.
        for (let i = 0; i < f.legs.length; i++) {
          const leg = f.legs[i]!;
          const typing = bar.current?.contains(document.activeElement) ?? false;
          leg.state = "flying";
          show();
          try {
            await h.checkpoint();
            const note = await fly(leg.step, h);
            leg.state = "done";
            if (note) leg.note = note;
          } catch (e) {
            const stopped = e instanceof Stopped;
            leg.state = stopped ? "stopped" : "failed";
            for (const l of f.legs.slice(i + 1)) l.state = "stopped";
            const left = f.legs.length - i - 1;
            end = stopped ? "Stopped." : `${e instanceof Missed ? e.message : toAppError(e).message}${left ? " The rest was left." : ""}`;
            show();
            break;
          }
          show();
          // Some of GitPilot's controls take the focus; give it back to whoever was typing here.
          if (typing && !document.querySelector("dialog[open]")) input.current?.focus();
        }
        if (flight.current === f) flight.current = null;
        setSays(end);
        setPointer(null);
        over.current = null;
        enter("idle");
      })();
    },
    [enter, host],
  );

  const carryOut = useCallback(
    async (steps: BurnerStep[], after: boolean) => {
      const mine = asked.current;
      const f = flight.current;
      if (f && !f.stopped && after) {
        f.legs.push(...steps.map((step): Leg => ({ step, state: "waiting" })));
        setLegs(f.legs.map((l) => ({ ...l })));
        return;
      }
      if (f) {
        // A new instruction replaces the old one -- once the old one has really let go.
        f.stopped = true;
        reviewRef.current?.answer(false);
        await f.over;
        if (asked.current !== mine) return;
      }
      takeOff(steps);
    },
    [takeOff],
  );

  const submit = useCallback(
    async (said: string) => {
      const words = said.trim();
      if (!words) return;
      setText("");
      const files = [...new Set((latest.current.status?.files ?? []).map((f) => f.path))];
      const r = read(words, { files, branches });
      if (r.kind === "control") {
        if (r.do === "stop") stop();
        else if (r.do === "pause") setPaused(true);
        else if (r.do === "resume") setPaused(false);
        else if (reviewRef.current) reviewRef.current.answer(true);
        else setPaused(false);
        return;
      }
      // The last instruction's steps have nothing to do with the answer to this one.
      if (!flight.current) setLegs([]);
      if (latest.current.activeRepo == null) return setSays("Open a repository first.");
      if (r.kind === "say") return setSays(r.say);
      const mine = ++asked.current;
      if (r.kind === "steps") return carryOut(r.steps, r.after);
      if (!aiRef.current) {
        return setSays(`I didn't get “${words}”. Try “stage everything and commit with message …”, or turn on AI in Settings → AI for freer wording.`);
      }
      const f = flight.current;
      if (f) f.paused = true;
      // Nothing new came of it: back to where things stood, a question still waiting included.
      const back = () => {
        const f = flight.current;
        if (f && reviewRef.current) {
          f.paused = false;
          enter("review");
        } else enter(f ? "paused" : "idle");
      };
      enter("thinking");
      setSays(null);
      try {
        const plan = await api.tokenBurnerPlan(latest.current.activeRepo.id, words);
        setTokens((n) => n + plan.tokens);
        if (asked.current !== mine) return;
        if (plan.steps.length === 0) {
          back();
          return setSays(plan.say || "That isn't something I can do here.");
        }
        await carryOut(plan.steps, false);
      } catch (e) {
        if (asked.current !== mine) return;
        back();
        setSays(toAppError(e).message);
      }
    },
    [branches, carryOut, enter, setPaused, stop],
  );

  // Hands free: while dictating, a pause in the words is the Enter key.
  useEffect(() => {
    if (!talking || !text.trim()) return;
    const t = window.setTimeout(() => void submit(text), SAID_MS);
    return () => window.clearTimeout(t);
  }, [talking, text, submit]);

  const talk = async () => {
    input.current?.focus();
    if (talking) return setTalking(false);
    try {
      await api.voiceTypingOpen();
      setTalking(true);
    } catch (e) {
      setSays(toAppError(e).message);
    }
  };

  if (!allowed || !open) return null;

  const under = phase !== "idle";
  const examples = [
    status?.files.length ? "stage everything" : "show me the history",
    ...(status?.files[0] ? [`show ${status.files[0].path}`] : []),
    "replay the last commit",
  ];
  const line =
    phase === "thinking"
      ? "Working out what you mean…"
      : phase === "paused"
        ? "Paused: you have the controls."
        : phase === "yours"
          ? "Your turn: answer the question on screen, and I'll carry on."
          : phase === "review"
            ? null
            : says;

  return (
    <>
      {pointer && <FlyingPointer at={pointer} />}
      <section
        ref={bar}
        aria-label="Token burner"
        className="gp-pop fixed bottom-4 right-4 z-[94] flex w-[400px] max-w-[calc(100vw-32px)] flex-col gap-2 rounded-md border border-border bg-surface p-3 shadow-overlay"
      >
        <header className="flex items-center gap-2">
          <MousePointer2 size={14} aria-hidden className="text-accent-text" />
          <h2 className="text-base font-semibold">Token burner</h2>
          <span className="flex-1 truncate text-xs text-faint" title="Simple instructions are read here, without AI. Others go to the AI provider in Settings, with file and branch names only.">
            {tokens > 0 ? `about ${tokens.toLocaleString()} tokens burned` : "0 tokens burned"}
          </span>
          {(phase === "flying" || phase === "paused") && (
            <Button size="sm" variant={phase === "paused" ? "primary" : "ghost"} icon={phase === "paused" ? <Play size={12} /> : <Pause size={12} />} onClick={() => setPaused(phase !== "paused")}>
              {phase === "paused" ? "Continue" : "Pause"}
            </Button>
          )}
          {under && (
            <Button size="sm" icon={<Square size={11} />} onClick={stop} title="Or press Escape twice">
              Stop
            </Button>
          )}
          <IconButton size="sm" label="Close Token burner" icon={<X size={14} />} onClick={close} />
        </header>

        {legs.length > 0 && (
          <ol aria-label="Steps" className="flex max-h-40 flex-col gap-0.5 overflow-y-auto">
            {legs.map((l, i) => (
              <li key={i} className={cx("flex items-center gap-2 text-sm", l.state === "waiting" || l.state === "stopped" ? "text-muted" : "text-text")}>
                <LegIcon state={l.state} />
                <span className="min-w-0 flex-1 truncate" title={describe(l.step)}>
                  {describe(l.step)}
                </span>
                <span className={cx("shrink-0 text-xs", l.note ? "text-muted" : "sr-only")}>{l.note ?? STATE_WORDS[l.state]}</span>
              </li>
            ))}
          </ol>
        )}

        {review && (
          <div role="group" aria-label="Before I do this" className="rounded border border-warning/30 bg-warning-bg p-2.5">
            <p className="flex items-center gap-1.5 text-base font-medium">
              <Hand size={14} aria-hidden className="shrink-0 text-warning" />
              {review.question}
            </p>
            {review.detail && <p className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap break-words text-sm text-muted">{review.detail}</p>}
            <div className="mt-2 flex justify-end gap-2">
              <Button size="sm" onClick={() => review.answer(false)}>
                Don't
              </Button>
              <Button size="sm" variant="primary" onClick={() => review.answer(true)}>
                {review.yes}
              </Button>
            </div>
          </div>
        )}

        <p aria-live="polite" className={cx("flex items-center gap-1.5 text-sm text-muted", !line && "sr-only")}>
          {phase === "thinking" && <Spinner size={12} />}
          {line ?? (review ? review.question : "")}
        </p>

        <form
          className="flex items-center gap-1.5"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void submit(text);
          }}
        >
          <input
            ref={input}
            aria-label="What should I do?"
            placeholder={talking ? "Listening. Say what to do…" : under ? "“wait”, “then push”, or something else…" : "Say what to do…"}
            value={text}
            maxLength={1000}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && phase === "idle") {
                e.stopPropagation();
                if (text) setText("");
                else close();
              }
            }}
            className="h-8 min-w-0 flex-1 rounded border border-border-strong bg-surface px-2 text-base text-text placeholder:text-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
          />
          {isWindows && (
            <IconButton
              label={talking ? "Stop listening for pauses" : "Talk (opens Windows voice typing)"}
              active={talking}
              icon={<Mic size={15} className={talking ? "animate-pulse text-danger" : undefined} />}
              onClick={() => void talk()}
              className="h-8 w-8"
            />
          )}
          <Button type="submit" variant="primary" aria-label="Go" disabled={!text.trim()} className="h-8" icon={<ArrowUp size={14} />} />
        </form>

        {!under && legs.length === 0 && !text && (
          <div className="flex flex-wrap gap-1.5">
            {examples.map((x) => (
              <button key={x} type="button" onClick={() => void submit(x)} className="max-w-full truncate rounded-full border border-border px-2 text-xs leading-5 text-muted hover:bg-surface-2 hover:text-text">
                {x}
              </button>
            ))}
          </div>
        )}
        {!under && legs.length === 0 && <p className="text-xs text-faint">It uses GitPilot's own buttons and asks before a commit, pull or push. Click anywhere to take over. {modKey}+Shift+Space opens this.</p>}
      </section>
    </>
  );
}
