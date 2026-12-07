import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import { api } from "@/lib/api";
import { toAppError } from "@/lib/errors";
import { absoluteTime, relativeTime } from "@/lib/format";
import { layoutGraph } from "@/lib/graph";
import { useStore } from "@/store/AppStore";

const PAGE = 400;
/** Horizontal distance between neighbouring commits, before zoom. */
const STEP = 26;
/** Vertical distance between lanes. */
const LANE = 34;
const TOP = 44;
const PAD = 28;
const ZOOMS = [0.5, 0.7, 1, 1.4, 2] as const;

const COLORS = ["var(--accent)", "var(--added)", "var(--modified)", "var(--renamed)", "var(--conflict)", "var(--removed)", "var(--text-muted)"];
const laneColor = (i: number) => COLORS[i % COLORS.length]!;

interface Node {
  commit: CommitSummary;
  /** Index from the oldest commit, which is also its place along the time axis. */
  order: number;
  lane: number;
  color: number;
  merge: boolean;
}

/** A day label above the first commit made on that day, so the axis means something. */
function ticks(nodes: Node[]): { x: number; label: string }[] {
  const out: { x: number; label: string }[] = [];
  let last = "";
  for (const n of nodes) {
    const day = new Date(n.commit.authorTime * 1000).toDateString();
    if (day === last) continue;
    last = day;
    const d = new Date(n.commit.authorTime * 1000);
    out.push({ x: n.order, label: d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) });
  }
  return out;
}

/**
 * The repository as a map rather than a list.
 *
 * History already answers "what happened, newest first", and a graph drawn down the side of that
 * list can only ever be a decoration on it. This turns the picture on its side: time runs left to
 * right along an axis with dates on it, every branch is a lane of its own stacked down the view,
 * and the lines between the dots are the parent links. The shape of a release -- a long trunk, a
 * side branch that ran for a week, four merges in one afternoon -- is then something you can take
 * in at a glance instead of reconstructing from forty rows.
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
  const [hovered, setHovered] = useState<string | null>(null);
  const [detail, setDetail] = useState<CommitDetail | null>(null);
  const [detailError, setDetailError] = useState<AppError | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(false);

  const zoom = ZOOMS[zoomStep] ?? 1;
  const step = STEP * zoom;

  useEffect(() => {
    setLimit(PAGE);
    setSelected(null);
    atEnd.current = false;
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
      .catch((e) => live && setDetailError(toAppError(e)))
      .finally(() => undefined);
    return () => {
      live = false;
    };
  }, [id, selected, revision]);

  // Lanes come from the same layout History uses, so the two can never disagree about the
  // repository's shape; only the direction they are drawn in differs.
  const nodes = useMemo<Node[]>(() => {
    if (!commits) return [];
    const rows = layoutGraph(commits);
    const n = commits.length;
    return commits.map((commit, i) => {
      const row = rows[i];
      return {
        commit,
        order: n - 1 - i,
        lane: row?.col ?? 0,
        color: row?.color ?? 0,
        merge: commit.parents.length > 1,
      };
    });
  }, [commits]);

  const byHash = useMemo(() => new Map(nodes.map((n) => [n.commit.hash, n])), [nodes]);
  const lanes = useMemo(() => nodes.reduce((m, n) => Math.max(m, n.lane + 1), 1), [nodes]);
  const axis = useMemo(() => ticks(nodes), [nodes]);

  const x = useCallback((order: number) => PAD + order * step, [step]);
  const y = (lane: number) => TOP + lane * LANE;
  const width = PAD * 2 + Math.max(1, nodes.length) * step;
  const height = TOP + lanes * LANE + PAD;

  // Newest is on the right, where time ends; start there so the latest work is what you see.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || nodes.length === 0 || atEnd.current) return;
    el.scrollLeft = el.scrollWidth;
    atEnd.current = true;
  }, [nodes.length]);

  const move = (delta: number) => {
    const i = nodes.findIndex((n) => n.commit.hash === selected);
    const next = nodes[Math.min(nodes.length - 1, Math.max(0, (i === -1 ? 0 : i) + delta))];
    if (!next) return;
    setSelected(next.commit.hash);
    const el = scroller.current;
    const px = x(next.order);
    if (el && (px < el.scrollLeft + 60 || px > el.scrollLeft + el.clientWidth - 60)) {
      el.scrollLeft = px - el.clientWidth / 2;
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

  const shown = byHash.get(hovered ?? selected ?? "") ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-sm text-muted">
        <span>
          {commits.length} commit{commits.length === 1 ? "" : "s"} · {lanes} lane{lanes === 1 ? "" : "s"} · oldest left,
          newest right
        </span>
        <span className="flex-1" />
        <IconButton label="Zoom out" icon={<Minus size={14} />} size="sm" disabled={zoomStep === 0} onClick={() => setZoomStep((z) => Math.max(0, z - 1))} />
        <span className="w-10 text-center font-mono text-xs">{Math.round(zoom * 100)}%</span>
        <IconButton label="Zoom in" icon={<Plus size={14} />} size="sm" disabled={zoomStep === ZOOMS.length - 1} onClick={() => setZoomStep((z) => Math.min(ZOOMS.length - 1, z + 1))} />
        <IconButton label="Reset zoom" icon={<RotateCcw size={14} />} size="sm" onClick={() => setZoomStep(2)} />
      </div>

      <div
        ref={scroller}
        role="group"
        aria-label="Commit map"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            // Right means later in time, which is earlier in the list.
            move(e.key === "ArrowRight" ? -1 : 1);
          }
        }}
        className="flex min-h-0 flex-1 items-center overflow-auto outline-none"
      >
        {/* Centred while the map is shorter than the view, scrolled once it isn't. */}
        <svg width={width} height={height} className="shrink-0" style={{ display: "block" }}>
          {/* The time axis: a day's first commit gets a tick and a date. */}
          {axis.map((t) => (
            <g key={t.x}>
              <line x1={x(t.x)} y1={TOP - 16} x2={x(t.x)} y2={height - PAD} stroke="var(--border)" strokeWidth={1} strokeDasharray="2 4" />
              <text x={x(t.x) + 3} y={16} fill="var(--text-faint)" fontSize={10}>
                {t.label}
              </text>
            </g>
          ))}

          {/* Parent links. Drawn first so the dots sit on top of them. */}
          {nodes.map((n) =>
            n.commit.parents.map((p, pi) => {
              const parent = byHash.get(p);
              if (!parent) return null;
              const x1 = x(parent.order);
              const y1 = y(parent.lane);
              const x2 = x(n.order);
              const y2 = y(n.lane);
              const mid = (x1 + x2) / 2;
              // The second parent of a merge keeps the branch's own colour on the way in.
              const color = laneColor(pi === 0 ? n.color : parent.color);
              return (
                <path
                  key={`${n.commit.hash}-${p}`}
                  d={y1 === y2 ? `M${x1} ${y1}H${x2}` : `M${x1} ${y1}C${mid} ${y1} ${mid} ${y2} ${x2} ${y2}`}
                  stroke={color}
                  strokeWidth={1.75}
                  fill="none"
                  opacity={0.9}
                />
              );
            }),
          )}

          {nodes.map((n) => {
            const active = n.commit.hash === selected;
            const cx = x(n.order);
            const cy = y(n.lane);
            const refs = n.commit.refs;
            return (
              <g key={n.commit.hash}>
                {/* A generous invisible target: the dots are small on purpose. */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={Math.max(9, step / 2)}
                  fill="transparent"
                  className="cursor-pointer"
                  onClick={() => setSelected(n.commit.hash)}
                  onMouseEnter={() => setHovered(n.commit.hash)}
                  onMouseLeave={() => setHovered((h) => (h === n.commit.hash ? null : h))}
                />
                {active && <circle cx={cx} cy={cy} r={9} fill="none" stroke={laneColor(n.color)} strokeWidth={1.5} opacity={0.8} />}
                <circle
                  cx={cx}
                  cy={cy}
                  r={n.merge ? 4 : 5}
                  fill={n.merge ? "var(--surface)" : laneColor(n.color)}
                  stroke={laneColor(n.color)}
                  strokeWidth={n.merge ? 2.5 : 0}
                  pointerEvents="none"
                />
                {refs.length > 0 && (
                  <text x={cx} y={cy - 12} fill={laneColor(n.color)} fontSize={10} fontWeight={600} textAnchor="middle" pointerEvents="none">
                    {refs[0]}
                    {refs.length > 1 ? ` +${refs.length - 1}` : ""}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {/* One strip below, not a panel beside: the map keeps the full width it needs. */}
      <div className="min-h-[104px] shrink-0 border-t border-border bg-surface px-3 py-2">
        {detailError ? (
          <ErrorNotice error={detailError} compact />
        ) : !shown ? (
          <p className="text-base text-muted">Hover a dot to see what it is, click one to see what it changed.</p>
        ) : (
          <div className="flex gap-4">
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-medium">{shown.commit.subject}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                <code className="rounded-sm bg-surface-2 px-1.5 py-0.5 font-mono text-xs">{shown.commit.shortHash}</code>
                <span>{shown.commit.authorName}</span>
                <span title={absoluteTime(shown.commit.authorTime)}>{relativeTime(shown.commit.authorTime)}</span>
                {shown.merge && <Badge tone="accent">Merge</Badge>}
                {shown.commit.refs.map((r) => (
                  <Badge key={r}>{r}</Badge>
                ))}
              </p>
              {detail && detail.summary.hash === shown.commit.hash && (
                <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5">
                  {detail.files.slice(0, 6).map((f) => (
                    <li key={f.path} className="flex items-center gap-1.5 text-sm" title={f.path}>
                      <StatusGlyph change={f.change} />
                      <span className="max-w-[260px] truncate">{f.path}</span>
                    </li>
                  ))}
                  {detail.files.length > 6 && <li className="text-sm text-muted">and {detail.files.length - 6} more</li>}
                </ul>
              )}
            </div>
            <div className="flex shrink-0 flex-col gap-1.5">
              <Button
                size="sm"
                icon={<History size={14} />}
                onClick={() => {
                  setHistoryJump(shown.commit.hash);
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
                  void writeText(shown.commit.hash)
                    .then(() => notify({ tone: "success", title: "Hash copied" }))
                    .catch(() => notify({ tone: "error", title: "Couldn't copy the hash" }));
                }}
              />
            </div>
          </div>
        )}
        {hasMore && (
          <Button className="mt-1.5" size="sm" variant="ghost" onClick={() => setLimit((l) => l + PAGE)}>
            Draw older commits
          </Button>
        )}
      </div>
    </div>
  );
}
