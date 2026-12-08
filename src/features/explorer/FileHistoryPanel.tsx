import { useCallback, useEffect, useMemo, useState } from "react";
import { CornerDownRight, History, Plus } from "lucide-react";
import type { FileChange } from "@/bindings/FileChange";
import type { FileChangeKind } from "@/bindings/FileChangeKind";
import type { ChangeType } from "@/bindings/ChangeType";
import type { FileDiff } from "@/bindings/FileDiff";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { StatusGlyph } from "@/components/ui/StatusGlyph";
import { HSplitter, usePanelHeight } from "@/components/ui/Splitter";
import { cx } from "@/components/ui/cx";
import { DiffViewer } from "@/features/diff/DiffViewer";
import { api } from "@/lib/api";
import type { AppError } from "@/bindings/AppError";
import { toAppError } from "@/lib/errors";
import { absoluteTime, plural, relativeTime } from "@/lib/format";
import { useStore } from "@/store/AppStore";

const PAGE = 40;

/** The glyph vocabulary is the one the Changes view uses, so a letter means the same thing. */
const GLYPH: Record<FileChangeKind, ChangeType> = {
  added: "added",
  modified: "modified",
  renamed: "renamed",
  copied: "copied",
  deleted: "deleted",
  typeChanged: "typeChanged",
  other: "modified",
};

/** The heading a commit falls under: today, yesterday, this month, or the month it happened in. */
export function periodOf(unixSeconds: number, now: number = Date.now() / 1000): string {
  const days = Math.floor((now - unixSeconds) / 86400);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "Earlier this week";
  const d = new Date(unixSeconds * 1000);
  const sameYear = new Date(now * 1000).getFullYear() === d.getFullYear();
  return d.toLocaleDateString(undefined, sameYear ? { month: "long" } : { month: "long", year: "numeric" });
}

/** Someone's initials, for the little round mark that saves repeating a name on every row. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  // By code point, not by code unit: an emoji or an astral character is one letter here and
  // two array slots in a JavaScript string, and half of one renders as a replacement square.
  const firstOf = (word: string) => Array.from(word)[0] ?? "";
  const first = firstOf(parts[0]!);
  const last = parts.length > 1 ? firstOf(parts[parts.length - 1]!) : "";
  return (first + last).toUpperCase();
}

/**
 * How much of the change was additions, as a bar.
 *
 * The widest change in the list sets the full width, so the bars compare commits with each other
 * rather than with an arbitrary ceiling: one commit twice as wide as another really did about
 * twice as much to this file.
 */
function ChangeBar({ change, biggest }: { change: FileChange; biggest: number }) {
  if (change.binary) {
    return <span className="shrink-0 text-right text-[11px] text-muted @[22rem]:w-24">binary</span>;
  }
  const total = change.added + change.removed;
  const share = biggest > 0 ? Math.min(1, total / biggest) : 0;
  const width = total === 0 ? 0 : Math.max(0.08, share) * 44;
  const addPart = total > 0 ? (change.added / total) * width : 0;
  return (
    <span
      className="flex shrink-0 items-center justify-end gap-1.5 @[22rem]:w-24"
      title={`${change.added} added, ${change.removed} removed`}
    >
      <span className="font-mono text-[11px] tabular-nums">
        <span className="text-added">+{change.added}</span>{" "}
        <span className="text-removed">−{change.removed}</span>
      </span>
      <span aria-hidden className="hidden h-2 w-11 items-center gap-px @[22rem]:flex">
        <span className="h-full rounded-sm bg-added" style={{ width: `${addPart}px` }} />
        <span className="h-full rounded-sm bg-removed" style={{ width: `${width - addPart}px` }} />
      </span>
    </span>
  );
}

/**
 * One file's evolution: every commit that touched it, newest first, and the change it made there.
 *
 * Drawn as a timeline rather than a table. The spine down the left side is the file's life; each
 * commit is a mark on it, grouped under the period it happened in, with a bar saying how much it
 * did relative to the biggest change in the list. Renames are followed, and each row knows the
 * name the file had at the time, so the diff shown is the right one even after the file moved.
 */
export function FileHistoryPanel({ path, onOpenCommit }: { path: string; onOpenCommit?: (hash: string) => void }) {
  const { activeRepo, settings, saveSettings, revision } = useStore();
  const id = activeRepo?.id;
  const [limit, setLimit] = useState(PAGE);
  const [timeline, setTimeline] = useState<FileChange[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [diff, setDiff] = useState<FileDiff | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<AppError | null>(null);
  const [listH, setListH] = usePanelHeight("fileTimeline", 240, 110, 640);

  // A different file starts over, rather than showing the previous file's rows.
  useEffect(() => {
    setLimit(PAGE);
    setTimeline(null);
    setSelected(null);
    setDiff(null);
  }, [path]);

  useEffect(() => {
    if (id == null) return;
    let live = true;
    setError(null);
    api
      .fileTimeline(id, path, limit)
      .then((t) => {
        if (!live) return;
        setTimeline(t.changes);
        setHasMore(t.hasMore);
        setSelected((cur) => cur ?? t.changes[0]?.hash ?? null);
      })
      .catch((e) => live && setError(toAppError(e)));
    return () => {
      live = false;
    };
  }, [id, path, limit, revision]);

  const current = useMemo(() => timeline?.find((c) => c.hash === selected) ?? null, [timeline, selected]);
  const biggest = useMemo(
    () => (timeline ?? []).reduce((m, c) => Math.max(m, c.binary ? 0 : c.added + c.removed), 0),
    [timeline],
  );

  useEffect(() => {
    if (id == null || !current) {
      setDiff(null);
      return;
    }
    let live = true;
    setDiffLoading(true);
    setDiffError(null);
    api
      .commitDiffFile(id, current.hash, current.path, current.origPath)
      .then((d) => live && setDiff(d))
      .catch((e) => live && setDiffError(toAppError(e)))
      .finally(() => live && setDiffLoading(false));
    return () => {
      live = false;
    };
  }, [id, current]);

  const more = useCallback(() => setLimit((l) => l + PAGE), []);

  const move = (d: -1 | 1) => {
    const rows = timeline ?? [];
    const i = rows.findIndex((c) => c.hash === selected);
    const next = rows[Math.min(rows.length - 1, Math.max(0, i + d))];
    if (next) setSelected(next.hash);
  };

  if (error) return <ErrorNotice className="m-3" error={error} />;
  if (!timeline) return <Spinner label="Reading this file's history" />;
  if (timeline.length === 0) {
    return (
      <EmptyState icon={<History size={22} />} title="No commits yet">
        Nothing in this repository's history has touched {path}.
      </EmptyState>
    );
  }

  const oldest = timeline[timeline.length - 1]!;
  const newest = timeline[0]!;
  let lastPeriod = "";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-baseline gap-2 border-b border-border px-3 py-1.5 text-sm text-muted">
        <span className="text-text">{plural(timeline.length, "commit")}</span>
        <span>
          {hasMore ? "most recently" : "last"} {relativeTime(newest.when)}
          {!hasMore && <> · first {relativeTime(oldest.when)}</>}
        </span>
      </div>

      <div
        role="listbox"
        aria-label={`Commits that changed ${path}`}
        aria-activedescendant={selected ? `tl-${selected}` : undefined}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            move(1);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            move(-1);
          }
        }}
        className="@container min-h-0 shrink-0 overflow-auto outline-none"
        style={{ height: listH }}
      >
        {timeline.map((c) => {
          const active = c.hash === selected;
          const period = periodOf(c.when);
          const heading = period === lastPeriod ? null : period;
          lastPeriod = period;
          return (
            <div key={c.hash}>
              {heading && (
                <div className="sticky top-0 z-10 bg-surface/95 px-3 pt-2 pb-1 text-xs font-medium text-faint backdrop-blur-sm">
                  {heading}
                </div>
              )}
              <div
                id={`tl-${c.hash}`}
                role="option"
                aria-selected={active}
                onClick={() => setSelected(c.hash)}
                onDoubleClick={() => onOpenCommit?.(c.hash)}
                className={cx(
                  "group relative flex cursor-default items-center gap-2.5 py-1.5 pr-3 pl-3 text-[13px]",
                  active ? "bg-selection" : "hover:bg-surface-2",
                )}
              >
                {/* The spine: the file's life, with this commit as a mark on it. */}
                <span aria-hidden className="relative flex w-3 shrink-0 self-stretch justify-center">
                  <span className="absolute inset-y-0 w-px bg-border" />
                  <span
                    className={cx(
                      "relative mt-[7px] h-2 w-2 shrink-0 rounded-full border-2",
                      active ? "border-accent bg-accent" : "border-border-strong bg-surface",
                    )}
                  />
                </span>
                <StatusGlyph change={GLYPH[c.kind]} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{c.subject}</span>
                  {c.origPath && (
                    <span
                      className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted"
                      title={`Renamed from ${c.origPath}`}
                    >
                      <CornerDownRight size={11} aria-hidden />
                      was {c.origPath}
                    </span>
                  )}
                </span>
                <ChangeBar change={c} biggest={biggest} />
                <span
                  aria-hidden
                  title={`${c.author} <${c.email}>`}
                  className="hidden h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-3 text-[9px] font-semibold text-muted @[26rem]:flex"
                >
                  {initials(c.author)}
                </span>
                <span
                  className="hidden w-20 shrink-0 truncate text-right text-[11px] text-muted @[19rem]:block"
                  title={absoluteTime(c.when)}
                >
                  {relativeTime(c.when)}
                </span>
                <code className="hidden w-14 shrink-0 text-right font-mono text-[11px] text-faint @[32rem]:block">
                  {c.short}
                </code>
              </div>
            </div>
          );
        })}
        {hasMore && (
          <div className="px-3 py-2">
            <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={more}>
              Show older commits
            </Button>
          </div>
        )}
      </div>

      <HSplitter height={listH} onChange={setListH} label="Resize the timeline" />

      <div className="min-h-0 flex-1 bg-surface">
        <DiffViewer
          diff={diff}
          loading={diffLoading}
          error={diffError}
          mode={settings?.diffMode ?? "unified"}
          onModeChange={(m) => void saveSettings({ diffMode: m })}
          highlight={settings?.syntaxHighlighting ?? true}
          emptyTitle="Nothing to show"
          emptyBody="Pick a commit above to see what it did to this file."
        />
      </div>
    </div>
  );
}
