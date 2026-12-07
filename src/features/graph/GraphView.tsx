import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, GitMerge, Hammer, History, Minus, Plus, RotateCcw } from "lucide-react";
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
import { layoutTree } from "@/lib/tree";
import { useStore } from "@/store/AppStore";

const PAGE = 400;
const PAD = 60;
const ZOOMS = [0.4, 0.6, 1, 1.5, 2.2] as const;

const COLORS = ["var(--accent)", "var(--added)", "var(--renamed)", "var(--modified)", "var(--conflict)", "var(--removed)", "var(--file-style)", "var(--file-image)"];
/** The trunk keeps the accent colour; every limb takes the next one along. */
const limbColor = (i: number) => COLORS[i % COLORS.length]!;

/** How thick a limb carrying `weight` commits is drawn. Thick trunk, thin twigs. */
const thickness = (weight: number) => Math.min(7, 1.4 + Math.log2(weight + 1) * 0.85);

/**
 * The repository as a tree that actually branches.
 *
 * Every Git client draws the same picture: parallel vertical lanes, one commit per row, newest
 * first. That is a list with a drawing down the side of it, and History already is that list.
 * This answers a different question -- what shape did the work take -- and a shape is a picture,
 * so it is drawn as one.
 *
 * The first commit is the root at the bottom. Following first parents gives a real tree, and each
 * commit hands its children a share of the angle it has to give away in proportion to how much
 * work hangs off them, so the trunk carries the bulk of the history more or less straight up and
 * everything else leaves it at an angle and thins as it goes. A merge is the limb curving back
 * into the trunk, which is what a merge is. Thickness is the size of the subtree, so you can see
 * at a glance where the work went.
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

  const tree = useMemo(() => layoutTree(commits ?? []), [commits]);
  const byHash = useMemo(() => new Map((commits ?? []).map((c) => [c.hash, c])), [commits]);

  const at = useCallback(
    (hash: string) => {
      const p = tree.places.get(hash);
      return p ? { x: PAD + p.x * zoom, y: PAD + p.y * zoom, place: p } : null;
    },
    [tree, zoom],
  );

  const width = PAD * 2 + tree.width * zoom;
  const height = PAD * 2 + tree.height * zoom;

  /**
   * Names where they point. Two names at the same height on the same side would sit on top of
   * each other, so each one that would collide is nudged down until it doesn't.
   */
  const labels = useMemo(() => {
    const out: { commit: CommitSummary; limb: number; x: number; y: number; left: boolean }[] = [];
    const takenLeft: number[] = [];
    const takenRight: number[] = [];
    const mid = (tree.width * zoom) / 2;
    for (const c of commits ?? []) {
      const place = tree.places.get(c.hash);
      if (!place || c.refs.length === 0) continue;
      const left = place.x * zoom > mid;
      const taken = left ? takenLeft : takenRight;
      let y = PAD + place.y * zoom + 4;
      while (taken.some((t) => Math.abs(t - y) < 13)) y += 13;
      taken.push(y);
      out.push({ commit: c, limb: place.limb, x: PAD + place.x * zoom, y, left });
    }
    return out;
  }, [commits, tree, zoom]);

  if (error) return <ErrorNotice className="m-3" error={error} />;
  if (!commits) return <Spinner label="Reading the history" />;
  if (commits.length === 0) {
    return (
      <EmptyState icon={<GitMerge size={22} />} title="Nothing to draw yet">
        Make your first commit and it will grow from here.
      </EmptyState>
    );
  }

  const shown = byHash.get(hovered ?? selected ?? "") ?? null;
  const shownPlace = shown ? tree.places.get(shown.hash) : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border bg-warning-bg px-3 py-1.5 text-sm text-warning">
        <Hammer size={14} className="shrink-0" aria-hidden />
        <span>
          Graph is still being worked on. On a history with many branches alive at once the limbs can still
          cross, and the shape is likely to keep changing between releases.
        </span>
      </div>
      <div className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-sm text-muted">
        <span>
          {commits.length} commit{commits.length === 1 ? "" : "s"} on {tree.limbCount} branch
          {tree.limbCount === 1 ? "" : "es"} · the first commit is the root, the thickest limb is where the work went
        </span>
        <span className="flex-1" />
        <IconButton label="Zoom out" icon={<Minus size={14} />} size="sm" disabled={zoomStep === 0} onClick={() => setZoomStep((z) => Math.max(0, z - 1))} />
        <span className="w-10 text-center font-mono text-xs">{Math.round(zoom * 100)}%</span>
        <IconButton label="Zoom in" icon={<Plus size={14} />} size="sm" disabled={zoomStep === ZOOMS.length - 1} onClick={() => setZoomStep((z) => Math.min(ZOOMS.length - 1, z + 1))} />
        <IconButton label="Reset zoom" icon={<RotateCcw size={14} />} size="sm" onClick={() => setZoomStep(2)} />
      </div>

      <div ref={scroller} role="group" aria-label="Commit tree" tabIndex={0} className="flex min-h-0 flex-1 justify-center overflow-auto outline-none">
        <svg width={width} height={height} className="shrink-0" style={{ display: "block" }}>
          {/* The limbs: one segment per commit, drawn as thick as the work hanging off it. */}
          {tree.limbs.map((l) => {
            const from = at(l.from);
            const to = at(l.to);
            if (!from || !to) return null;
            const mid = (from.y + to.y) / 2;
            return (
              <path
                key={`${l.from}-${l.to}`}
                d={`M${from.x} ${from.y}C${from.x} ${mid} ${to.x} ${mid} ${to.x} ${to.y}`}
                stroke={limbColor(l.limb)}
                strokeWidth={thickness(l.weight) * Math.min(1.6, Math.max(0.7, zoom))}
                strokeLinecap="round"
                fill="none"
              />
            );
          })}

          {/* A merge: the limb curving back into the trunk, drawn lighter so the limb it
              belongs to still reads as the way the work went. */}
          {tree.joins.map((j) => {
            const from = at(j.from);
            const to = at(j.to);
            if (!from || !to) return null;
            const mid = (from.y + to.y) / 2;
            return (
              <path
                key={`join-${j.from}-${j.to}`}
                d={`M${from.x} ${from.y}C${from.x} ${mid} ${to.x} ${mid} ${to.x} ${to.y}`}
                stroke={limbColor(j.limb)}
                strokeWidth={1.6}
                strokeDasharray="4 3"
                strokeLinecap="round"
                fill="none"
                opacity={0.85}
              />
            );
          })}

          {commits.map((c) => {
            const p = at(c.hash);
            if (!p) return null;
            const merge = c.parents.length > 1;
            const active = c.hash === selected;
            const color = limbColor(p.place.limb);
            const r = p.place.tip ? 5 : merge ? 4.5 : 3.5;
            return (
              <g key={c.hash}>
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={Math.max(9, 13 * zoom)}
                  fill="transparent"
                  className="cursor-pointer"
                  onClick={() => setSelected(c.hash)}
                  onMouseEnter={() => setHovered(c.hash)}
                  onMouseLeave={() => setHovered((h) => (h === c.hash ? null : h))}
                />
                {active && <circle cx={p.x} cy={p.y} r={11} fill="none" stroke={color} strokeWidth={1.5} opacity={0.9} />}
                <circle
                  cx={p.x}
                  cy={p.y}
                  r={r}
                  fill={merge ? "var(--surface)" : color}
                  stroke={color}
                  strokeWidth={merge ? 2.2 : 0}
                  pointerEvents="none"
                />
              </g>
            );
          })}

          {/* Names where they point, on the side the limb leans. */}
          {labels.map(({ commit, limb, x, y, left }) => {
            return (
              <text
                key={`label-${commit.hash}`}
                x={left ? x - 9 : x + 9}
                y={y}
                textAnchor={left ? "end" : "start"}
                fill={limbColor(limb)}
                fontSize={11}
                fontWeight={600}
                pointerEvents="none"
              >
                {commit.refs[0]}
                {commit.refs.length > 1 ? ` +${commit.refs.length - 1}` : ""}
              </text>
            );
          })}
        </svg>
      </div>

      {/* One strip below, not a panel beside: the tree keeps the full width it needs. */}
      <div className="min-h-[104px] shrink-0 border-t border-border bg-surface px-3 py-2">
        {detailError ? (
          <ErrorNotice error={detailError} compact />
        ) : !shown ? (
          <p className="text-base text-muted">Hover a commit to see what it is, click one to see what it changed.</p>
        ) : (
          <div className="flex gap-4">
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-medium">{shown.subject}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                <code className="rounded-sm bg-surface-2 px-1.5 py-0.5 font-mono text-xs">{shown.shortHash}</code>
                <span>{shown.authorName}</span>
                <span title={absoluteTime(shown.authorTime)}>{relativeTime(shown.authorTime)}</span>
                {shown.parents.length > 1 && <Badge tone="accent">Merge</Badge>}
                {shownPlace && shownPlace.weight > 1 && <span>{shownPlace.weight - 1} commits grew from here</span>}
                {shown.refs.map((r) => (
                  <Badge key={r}>{r}</Badge>
                ))}
              </p>
              {detail && detail.summary.hash === shown.hash && (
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
                  setHistoryJump(shown.hash);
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
                  void writeText(shown.hash)
                    .then(() => notify({ tone: "success", title: "Hash copied" }))
                    .catch(() => notify({ tone: "error", title: "Couldn't copy the hash" }));
                }}
              />
            </div>
          </div>
        )}
        {hasMore && (
          <Button className="mt-1.5" size="sm" variant="ghost" onClick={() => setLimit((l) => l + PAGE)}>
            Grow the older commits
          </Button>
        )}
      </div>
    </div>
  );
}
