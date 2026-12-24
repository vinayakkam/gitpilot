import type { FileDiff } from "@/bindings/FileDiff";

/** One line of a file as the burner shows it: added, removed, or there for context. */
export type BurnLine = { kind: "add" | "del" | "ctx"; text: string; no: number | null };

/** One file an agent is (or was) working on. */
export type BurnFile = { path: string; lines: BurnLine[]; adds: number; dels: number };

/** Lines a file gets at most, so a generated lock file doesn't take the evening. */
export const MAX_LINES = 240;

/** A diff as the burner's lines: every hunk, `@@` gaps left out, context kept for reading. */
export function linesOf(diff: FileDiff, max = MAX_LINES): BurnLine[] {
  const out: BurnLine[] = [];
  for (const h of diff.hunks) {
    for (const l of h.lines) {
      if (out.length >= max) return out;
      if (l.kind === "add") out.push({ kind: "add", text: l.content, no: l.newNo });
      else if (l.kind === "del") out.push({ kind: "del", text: l.content, no: l.oldNo });
      else if (l.kind === "context") out.push({ kind: "ctx", text: l.content, no: l.newNo });
    }
  }
  return out;
}

export function burnFile(path: string, diff: FileDiff): BurnFile {
  return { path, lines: linesOf(diff), adds: diff.additions, dels: diff.deletions };
}

/** What a file's change looks like right now; when it differs from last time, someone is at it. */
export function fingerprint(f: BurnFile): string {
  return `${f.adds}/${f.dels}\n${f.lines.map((l) => l.kind[0] + l.text).join("\n")}`;
}

/**
 * Which of `next`'s changed lines are new since `prev`: the lines an agent just wrote. Counted
 * as a multiset, so a line that was there before and is still there is not news, but a second
 * copy of it is.
 */
export function freshLines(prev: BurnLine[] | undefined, next: BurnLine[]): Set<number> {
  const seen = new Map<string, number>();
  for (const l of prev ?? []) {
    if (l.kind === "ctx") continue;
    const k = l.kind + l.text;
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  const fresh = new Set<number>();
  next.forEach((l, i) => {
    if (l.kind === "ctx") return;
    const k = l.kind + l.text;
    const n = seen.get(k) ?? 0;
    if (n > 0) seen.set(k, n - 1);
    else fresh.add(i);
  });
  return fresh;
}

/** Roughly four characters to a token, which is close enough for a counter nobody is billed for. */
export const tokensFor = (chars: number) => Math.round(chars / 4);

/** "just now", "12 s ago", "3 min ago", "5 h ago", "2 days ago". */
export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 3) return "just now";
  if (s < 60) return `${s} s ago`;
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** One burst of writing the Live view saw: who, which file, how much. */
export type BurnEvent = { at: number; path: string; agent: string; model?: string | null; adds: number; dels: number; tokens: number };

/** Events kept for the activity list and the rate, newest first. */
export const MAX_EVENTS = 80;

/** Tokens burned in the last `windowMs`: the rate shown as "per minute". */
export function burnRate(events: BurnEvent[], now: number, windowMs = 60_000): number {
  let n = 0;
  for (const e of events) if (now - e.at < windowMs && e.at <= now) n += e.tokens;
  return n;
}

/**
 * Tokens per bucket over the last `buckets × bucketMs`, oldest first: the sparkline. An event in
 * the future (a clock that stepped back) counts in the newest bucket rather than vanishing.
 */
export function burnSeries(events: BurnEvent[], now: number, buckets = 30, bucketMs = 10_000): number[] {
  const out = new Array<number>(buckets).fill(0);
  for (const e of events) {
    const back = Math.max(0, Math.floor((now - e.at) / bucketMs));
    if (back < buckets) out[buckets - 1 - back]! += e.tokens;
  }
  return out;
}

/** Tokens per writer, biggest first. */
export function tallyByAgent(events: BurnEvent[]): { agent: string; tokens: number; lines: number }[] {
  const m = new Map<string, { tokens: number; lines: number }>();
  for (const e of events) {
    const had = m.get(e.agent) ?? { tokens: 0, lines: 0 };
    m.set(e.agent, { tokens: had.tokens + e.tokens, lines: had.lines + e.adds + e.dels });
  }
  return [...m.entries()].map(([agent, v]) => ({ agent, ...v })).sort((a, b) => b.tokens - a.tokens);
}

/** How big the flame is: 0 cold, 1 warm, 2 burning, 3 on fire. Tokens per minute. */
export function flameLevel(rate: number): 0 | 1 | 2 | 3 {
  if (rate <= 0) return 0;
  if (rate < 200) return 1;
  if (rate < 1500) return 2;
  return 3;
}

/** "950", "1.2k", "34k", "1.5M". */
export function compact(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  // From 999,500 up, rounding would say "1000k".
  if (n < 999_500) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

/**
 * A model id as people say it: `claude-haiku-5-5` → "Haiku 5.5", `claude-3-5-sonnet-20241022` →
 * "Sonnet 3.5". Anything else is shown as it is.
 */
export function modelLabel(id: string | null | undefined): string | null {
  if (!id) return null;
  // "[1m]" is how Claude Code marks the long context window, not part of the version.
  const parts = id.replace(/\[[^\]]*\]$/, "").replace(/^claude-/, "").split("-").filter((p) => !/^\d{8}$/.test(p));
  const family = parts.find((p) => /^[a-z]+$/i.test(p));
  const version = parts.filter((p) => /^\d+$/.test(p)).join(".");
  if (!family) return id;
  const name = family[0]!.toUpperCase() + family.slice(1);
  return version ? `${name} ${version}` : name;
}
