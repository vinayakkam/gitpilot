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

/** "just now", "12 s ago", "3 min ago". */
export function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 3) return "just now";
  if (s < 60) return `${s} s ago`;
  return `${Math.round(s / 60)} min ago`;
}
