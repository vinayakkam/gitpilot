import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, GitMerge, History, Minus, Plus, RotateCcw } from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import type { AppError } from "@/bindings/AppError";
import type { CommitDetail } from "@/bindings/CommitDetail";
import type { CommitSummary } from "@/bindings/CommitSummary";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Badge, EmptyState, ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { StatusGlyph } from "@/components/ui/StatusGlyph";
import { cx } from "@/components/ui/cx";
import { api } from "@/lib/api";
import { toAppError } from "@/lib/errors";
import { absoluteTime, relativeTime } from "@/lib/format";
import { layoutGraph, type GraphRow } from "@/lib/graph";
import { useStore } from "@/store/AppStore";

const PAGE = 400;
const ROW_H = 26;
const LANE_W = 15;
const LEFT = 10;
/** Rows drawn above and below the window, so scrolling never shows a blank band. */
const OVERSCAN = 20;
const ZOOMS = [0.6, 0.8, 1, 1.3, 1.6] as const;

const COLORS = ["var(--accent)", "var(--added)", "var(--modified)", "var(--renamed)", "var(--conflict)", "var(--removed)", "var(--text-muted)"];
const laneColor = (i: number) => COLORS[i % COLORS.length]!;
const lx = (col: number) => LEFT + col * LANE_W;

/** The curves and the dot for one commit, drawn in its own row's coordinates. */
function RowShapes({ row, merge, active }: { row: GraphRow; merge: boolean; active: boolean }) {
  const mid = ROW_H / 2;
  const curve = (from: number, to: number, y0: number, y1: number) =>
    from === to
      ? `M${lx(from)} ${y0}V${y1}`
      : `M${lx(from)} ${y0}C${lx(from)} ${(y0 + y1) / 2} ${lx(to)} ${(y0 + y1) / 2} ${lx(to)} ${y1}`;
  return (
    <>
      {row.top.map(([from, to, color], i) => (
        <path key={`t${i}`} d={curve(from, to, 0, mid)} stroke={laneColor(color)} strokeWidth={1.75} fill="none" />
      ))}
      {row.bottom.map(([from, to, color], i) => (
        <path key={`b${i}`} d={curve(from, to, mid, ROW_H)} stroke={laneColor(color)} strokeWidth={1.75} fill="none" />
      ))}
      <circle
        cx={lx(row.col)}
        cy={mid}
        r={merge ? 3.5 : 4.5}
        fill={merge ? "var(--surface)" : laneColor(row.color)}
        stroke={laneColor(row.color)}
        strokeWidth={merge ? 2 : active ? 2 : 0}
      />
      {active && <circle cx={lx(row.col)} cy={mid} r={8} fill="none" stroke={laneColor(row.color)} strokeWidth={1.25} opacity={0.7} />}
    </>
  );
}

/**
 * The whole repository as one picture: every commit a dot on its lane, the lines
 * between them the parent links, refs marked where they point. The History list
 * answers "what happened"; this answers "what shape is this repository in".
 */
export function GraphView() {
  const { activeRepo, revision, setHistoryJump, setSection, notify } = useStore();
  const id = activeRepo?.id;
  const [limit, setLimit] = useState(PAGE);
  const [commits, setCommits] = useState<CommitSummary[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [zoomStep, setZoomStep] = useState(2);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<CommitDetail | null>(null);
  const [detailError, setDetailError] = useState<AppError | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 800 });

  const zoom = ZOOMS[zoomStep] ?? 1;

  useEffect(() => {
    setLimit(PAGE);
    setSelected(null);
  }, [id]);

  useEffect(() => {
    if (id == null) return;
    let live = true;
    api
      .log(id, { rev: null, skip: 0, limit, search: null, path: null })
      .then((p) => {
        if (!live) return;
        setCommits(p.commits);
        setHasMore(p.hasMore);
        setError(null);
      })
      .catch((e) => live && setError(toAppError(e)));
    return () => {
      live = false;
    };
  }, [id, limit, revision]);

  useEffect(() => {
    if (id == null || !selected) {
      setDetail(null);
      return;
    }
    let live = true;
    setDetailError(null);
    api
      .commitGet(id, selected)
      .then((d) => live && setDetail(d))
      .catch((e) => live && setDetailError(toAppError(e)));
    return () => {
      live = false;
    };
  }, [id, selected, revision]);

  const rows = useMemo(() => (commits ? layoutGraph(commits) : []), [commits]);
  const lanes = useMemo(() => rows.reduce((m, r) => Math.max(m, r.width), 1), [rows]);

  const measure = useCallback(() => {
    const el = scroller.current;
    if (el) setView({ top: el.scrollTop, height: el.clientHeight });
  }, []);
  useEffect(measure, [measure, zoom, commits]);

  const rowH = ROW_H * zoom;
  const first = Math.max(0, Math.floor(view.top / rowH) - OVERSCAN);
  const last = Math.min(rows.length, Math.ceil((view.top + view.height) / rowH) + OVERSCAN);
  const laneWidth = LEFT * 2 + lanes * LANE_W;

  const move = (delta: number) => {
    const i = commits?.findIndex((c) => c.hash === selected) ?? -1;
    const next = commits?.[Math.min((commits?.length ?? 1) - 1, Math.max(0, i + delta))];
    if (next) {
      setSelected(next.hash);
      const y = (commits?.indexOf(next) ?? 0) * rowH;
      const el = scroller.current;
      if (el && (y < el.scrollTop || y > el.scrollTop + el.clientHeight - rowH)) el.scrollTop = y - el.clientHeight / 2;
    }
  };

  if (error) return <ErrorNotice className="m-3" error={error} />;
  if (!commits) return <Spinner label="Reading the history" />;
  if (commits.length === 0) {
    return (
      <EmptyState icon={<GitMerge size={22} />} title="Nothing to draw yet">
        Make your first commit and it will appear here.
      </EmptyState>
    );
  }

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-subtle px-3 py-1.5 text-[12px] text-muted">
          <span>
            {commits.length} commit{commits.length === 1 ? "" : "s"} · {lanes} lane{lanes === 1 ? "" : "s"}
          </span>
          <span className="flex-1" />
          <IconButton label="Zoom out" icon={<Minus size={14} />} size="sm" disabled={zoomStep === 0} onClick={() => setZoomStep((z) => Math.max(0, z - 1))} />
          <span className="w-10 text-center font-mono text-[11px]">{Math.round(zoom * 100)}%</span>
          <IconButton
            label="Zoom in"
            icon={<Plus size={14} />}
            size="sm"
            disabled={zoomStep === ZOOMS.length - 1}
            onClick={() => setZoomStep((z) => Math.min(ZOOMS.length - 1, z + 1))}
          />
          <IconButton label="Reset zoom" icon={<RotateCcw size={14} />} size="sm" onClick={() => setZoomStep(2)} />
        </div>
        <div
          ref={scroller}
          onScroll={measure}
          tabIndex={0}
          role="group"
          aria-label="Commit graph"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              move(1);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              move(-1);
            }
          }}
          className="min-h-0 flex-1 overflow-auto outline-none"
        >
          <svg width="100%" height={rows.length * rowH} style={{ display: "block" }}>
            <g transform={`scale(${zoom})`}>
              {rows.slice(first, last).map((row, i) => {
                const index = first + i;
                const c = commits[index];
                if (!c) return null;
                const active = c.hash === selected;
                return (
                  <g key={c.hash} transform={`translate(0 ${index * ROW_H})`} id={`graph-${c.hash}`}>
                    <rect
                      x={0}
                      y={0}
                      width="100%"
                      height={ROW_H}
                      fill={active ? "var(--selected)" : "transparent"}
                      className="cursor-default"
                      onClick={() => setSelected(c.hash)}
                    />
                    <RowShapes row={row} merge={c.parents.length > 1} active={active} />
                    <text
                      x={laneWidth}
                      y={ROW_H / 2 + 4}
                      fill="var(--text)"
                      fontSize={12}
                      className="cursor-default select-none"
                      onClick={() => setSelected(c.hash)}
                    >
                      {c.refs.length > 0 && (
                        <tspan fill={laneColor(row.color)} fontWeight={600}>
                          {c.refs.join(", ")}{" "}
                        </tspan>
                      )}
                      <tspan>{c.subject}</tspan>
                      <tspan fill="var(--text-muted)">
                        {"  "}
                        {c.authorName} · {relativeTime(c.authorTime)} · {c.shortHash}
                      </tspan>
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
          {hasMore && (
            <div className="px-3 py-2">
              <Button size="sm" variant="ghost" onClick={() => setLimit((l) => l + PAGE)}>
                Draw older commits
              </Button>
            </div>
          )}
        </div>
      </div>
      <div className="w-[340px] shrink-0 overflow-auto border-l border-subtle bg-surface">
        {detailError ? (
          <ErrorNotice className="m-3" error={detailError} />
        ) : !detail ? (
          <EmptyState title="Pick a commit">Click a dot to see what that commit did.</EmptyState>
        ) : (
          <div className="flex flex-col gap-3 p-3">
            <div>
              <p className="text-[13px] font-medium">{detail.summary.subject}</p>
              <p className="mt-1 text-[11px] text-muted">
                {detail.summary.authorName} · <span title={absoluteTime(detail.summary.authorTime)}>{relativeTime(detail.summary.authorTime)}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <code className="rounded-sm bg-raised px-1.5 py-0.5 font-mono text-[11px]">{detail.summary.shortHash}</code>
              {detail.summary.parents.length > 1 && <Badge tone="accent">Merge</Badge>}
              {detail.summary.refs.map((r) => (
                <Badge key={r}>{r}</Badge>
              ))}
            </div>
            {detail.message.trim() !== detail.summary.subject && (
              <pre className="whitespace-pre-wrap break-words text-[12px] text-muted">{detail.message.trim()}</pre>
            )}
            <div className="flex gap-1.5">
              <Button
                size="sm"
                icon={<History size={14} />}
                onClick={() => {
                  setHistoryJump(detail.summary.hash);
                  setSection("history");
                }}
              >
                Open in History
              </Button>
              <IconButton
                label="Copy the full hash"
                icon={<Copy size={14} />}
                size="sm"
                onClick={() => {
                  void writeText(detail.summary.hash)
                    .then(() => notify({ tone: "success", title: "Hash copied" }))
                    .catch(() => notify({ tone: "error", title: "Couldn't copy the hash" }));
                }}
              />
            </div>
            <div>
              <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-muted">
                {detail.files.length} file{detail.files.length === 1 ? "" : "s"}
                {detail.comparedToFirstParent && " (against the first parent)"}
              </p>
              <ul className="flex flex-col gap-0.5">
                {detail.files.map((f) => (
                  <li key={f.path} className={cx("flex items-center gap-1.5 text-[12px]")} title={f.path}>
                    <StatusGlyph change={f.change} />
                    <span className="min-w-0 flex-1 truncate">{f.path}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
