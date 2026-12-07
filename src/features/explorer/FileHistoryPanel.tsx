import { useCallback, useEffect, useMemo, useState } from "react";
import { GitCommitHorizontal, History } from "lucide-react";
import type { FileChange } from "@/bindings/FileChange";
import type { FileChangeKind } from "@/bindings/FileChangeKind";
import type { ChangeType } from "@/bindings/ChangeType";
import type { FileDiff } from "@/bindings/FileDiff";
import { Button } from "@/components/ui/Button";
import { EmptyState, ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { StatusGlyph } from "@/components/ui/StatusGlyph";
import { cx } from "@/components/ui/cx";
import { DiffViewer } from "@/features/diff/DiffViewer";
import { api } from "@/lib/api";
import type { AppError } from "@/bindings/AppError";
import { toAppError } from "@/lib/errors";
import { absoluteTime, relativeTime } from "@/lib/format";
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

function Counts({ change }: { change: FileChange }) {
  if (change.binary) return <span className="shrink-0 text-[11px] text-muted">binary</span>;
  return (
    <span className="shrink-0 font-mono text-[11px]">
      <span className="text-added">+{change.added}</span> <span className="text-removed">−{change.removed}</span>
    </span>
  );
}

/**
 * One file's evolution: every commit that touched it, newest first, and the change
 * it made there. Renames are followed, and each row knows the name the file had at
 * the time, so the diff shown is the right one even after the file moved.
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

  if (error) return <ErrorNotice className="m-3" error={error} />;
  if (!timeline) return <Spinner label="Reading this file's history" />;
  if (timeline.length === 0) {
    return (
      <EmptyState icon={<History size={22} />} title="No commits yet">
        Nothing in this repository's history has touched {path}.
      </EmptyState>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ul className="max-h-[42%] min-h-0 shrink-0 overflow-auto border-b border-border" aria-label={`Commits that changed ${path}`}>
        {timeline.map((c) => {
          const active = c.hash === selected;
          return (
            <li key={c.hash}>
              <button
                type="button"
                aria-current={active}
                onClick={() => setSelected(c.hash)}
                onDoubleClick={() => onOpenCommit?.(c.hash)}
                className={cx(
                  "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-surface-2",
                  active && "bg-selection",
                )}
              >
                <StatusGlyph change={GLYPH[c.kind]} />
                <span className="min-w-0 flex-1 truncate">
                  {c.subject}
                  {c.origPath && (
                    <span className="ml-1.5 text-[11px] text-muted" title={`Renamed from ${c.origPath}`}>
                      ← {c.origPath}
                    </span>
                  )}
                </span>
                <Counts change={c} />
                <span className="shrink-0 text-[11px] text-muted" title={absoluteTime(c.when)}>
                  {relativeTime(c.when)}
                </span>
                <span className="shrink-0 truncate text-[11px] text-muted" style={{ maxWidth: 110 }} title={c.email}>
                  {c.author}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-muted">{c.short}</span>
              </button>
            </li>
          );
        })}
        {hasMore && (
          <li className="px-3 py-2">
            <Button size="sm" variant="ghost" icon={<GitCommitHorizontal size={14} />} onClick={more}>
              Show older commits
            </Button>
          </li>
        )}
      </ul>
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
