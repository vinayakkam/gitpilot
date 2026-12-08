import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, GitMerge, History, Leaf, Maximize2, Minus, Plus, RotateCcw, Trees } from "lucide-react";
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
import {
  ancestryOf,
  curveThrough,
  layoutTree,
  limbChains,
  woodOutline,
  type TreeLayout,
  type TreePlace,
} from "@/lib/tree";
import { useStore } from "@/store/AppStore";

const PAGE = 400;
const PAD = 72;
const ZOOMS = [0.35, 0.5, 0.7, 1, 1.4, 2] as const;

/** One colour per limb, so a branch is the same colour from where it leaves to where it ends. */
const LIMB = [
  "var(--tree-limb-1)",
  "var(--tree-limb-2)",
  "var(--tree-limb-3)",
  "var(--tree-limb-4)",
  "var(--tree-limb-5)",
  "var(--tree-limb-6)",
] as const;

/** The trunk is bark; every other limb takes a green of its own. */
const limbColor = (i: number) => (i === 0 ? "var(--tree-bark)" : LIMB[(i - 1) % LIMB.length]!);

/**
 * How wide the wood is where `weight` commits hang off it.
 *
 * A gentle power rather than a straight line: a trunk holding a thousand commits is about six
 * times the width of a twig holding one, not a thousand times. Linear would be a wall at the
 * bottom of the picture and nothing at all at the top.
 */
const thickness = (weight: number, scale: number) => Math.min(34, (2.6 + 2.1 * weight ** 0.45) * scale);

/** Wood darkens towards the trunk: a twig is young and pale, the trunk is bark. */
const woodColor = (weight: number) => (weight > 12 ? "var(--tree-bark)" : "var(--tree-bark-soft)");

/**
 * The repository as a tree.
 *
 * Every Git client draws the same picture: parallel vertical lanes, one commit per row, newest
 * first. That is a list with a drawing down the side of it, and History already is that list.
 * This answers a different question -- what shape did the work take -- and a shape is a picture,
 * so it is drawn as one.
 *
 * The first commit is the root at the bottom; the trunk is the heaviest path out of it; a branch
 * is a limb leaving at an angle, thinning as it goes, with a leaf at its tip. Limbs cannot cross
 * (see `lib/tree.ts`: every commit owns an angular wedge, and hands its children wedges inside
 * it). Clicking a commit lights up the path back to the root, which is the thing a picture can
 * say that a list cannot, and opens its details underneath.
 */
export function GraphView() {
  const { activeRepo, revision, setHistoryJump, setSection, notify } = useStore();
  const id = activeRepo?.id;
  const [limit, setLimit] = useState(PAGE);
  const [commits, setCommits] = useState<CommitSummary[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [zoomStep, setZoomStep] = useState(3);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [detail, setDetail] = useState<CommitDetail | null>(null);
  const [detailError, setDetailError] = useState<AppError | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  /** The repository whose tree has already been fitted to the window. */
  const fitted = useRef<number | null>(null);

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
  const chains = useMemo(() => limbChains(tree), [tree]);
  /**
   * How finely a limb is sampled into a shape. Ten points between commits is lovely on a few
   * hundred commits and is tens of thousands of path points on a big repository, which is felt
   * as lag on every zoom; a big tree is read from further away and needs fewer.
   */
  const steps = (commits?.length ?? 0) > 1500 ? 3 : (commits?.length ?? 0) > 500 ? 5 : 10;
  /** The path back to the root from whatever the pointer or the selection is on. */
  const lit = useMemo(() => ancestryOf(tree, hovered ?? selected), [tree, hovered, selected]);

  const fit = useCallback(() => {
    const el = scroller.current;
    if (!el || tree.width === 0 || el.clientWidth === 0) return false;
    const want = Math.min((el.clientWidth - PAD * 2) / tree.width, (el.clientHeight - PAD * 2) / tree.height);
    let best = 0;
    ZOOMS.forEach((z, i) => {
      if (z <= want) best = i;
    });
    setZoomStep(best);
    return true;
  }, [tree]);

  // Open on the whole tree rather than on a crop of its crown. Only the first time a
  // repository is drawn: after that the zoom is the user's, and a refresh must not undo it.
  useEffect(() => {
    if (!commits?.length || fitted.current === id) return;
    if (fit()) fitted.current = id ?? null;
  }, [commits, fit, id]);

  const at = useCallback(
    (hash: string): (TreePlace & { sx: number; sy: number }) | null => {
      const p = tree.places.get(hash);
      return p ? { ...p, sx: PAD + p.x * zoom, sy: PAD + p.y * zoom } : null;
    },
    [tree, zoom],
  );

  const width = PAD * 2 + tree.width * zoom;
  const height = PAD * 2 + tree.height * zoom;

  /**
   * Names where they point. Two names at the same height on the same side would sit on top of
   * each other, so each one that would collide is nudged along until it doesn't.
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
      while (taken.some((t) => Math.abs(t - y) < 14)) y += 14;
      taken.push(y);
      out.push({ commit: c, limb: place.limb, x: PAD + place.x * zoom, y, left });
    }
    return out;
  }, [commits, tree, zoom]);


  if (error) return <ErrorNotice className="m-3" error={error} />;
  if (!commits) return <Spinner label="Reading the history" />;
  if (commits.length === 0) {
    return (
      <EmptyState icon={<Trees size={22} />} title="Nothing has grown yet">
        Make your first commit and the tree will grow from it.
      </EmptyState>
    );
  }

  const shown = byHash.get(hovered ?? selected ?? "") ?? null;
  const shownPlace = shown ? tree.places.get(shown.hash) : null;
  const dim = lit.size > 1;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border px-3 py-1.5 text-sm text-muted">
        <span className="min-w-0 truncate">
          {commits.length} commit{commits.length === 1 ? "" : "s"} on {tree.limbCount} branch
          {tree.limbCount === 1 ? "" : "es"} · the first commit is the root; thickness is how much work grew from
          there
        </span>
        <span className="flex-1" />
        <IconButton
          label="Zoom out"
          icon={<Minus size={14} />}
          size="sm"
          disabled={zoomStep === 0}
          onClick={() => setZoomStep((z) => Math.max(0, z - 1))}
        />
        <span className="w-10 text-center font-mono text-xs">{Math.round(zoom * 100)}%</span>
        <IconButton
          label="Zoom in"
          icon={<Plus size={14} />}
          size="sm"
          disabled={zoomStep === ZOOMS.length - 1}
          onClick={() => setZoomStep((z) => Math.min(ZOOMS.length - 1, z + 1))}
        />
        <IconButton label="Fit the whole tree" icon={<Maximize2 size={14} />} size="sm" onClick={fit} />
        <IconButton label="Reset zoom" icon={<RotateCcw size={14} />} size="sm" onClick={() => setZoomStep(3)} />
      </div>

      <div
        ref={scroller}
        role="group"
        aria-label="Commit tree"
        tabIndex={0}
        className="flex min-h-0 flex-1 justify-center overflow-auto bg-[var(--tree-sky)] outline-none"
      >
        <svg ref={svg} width={width} height={height} className="shrink-0" style={{ display: "block" }}>
          <defs>
            {/* The ground the root sits in, so the tree is standing in something. */}
            <radialGradient id="gp-tree-ground" cx="50%" cy="100%" r="70%">
              <stop offset="0%" stopColor="var(--tree-ground)" stopOpacity="0.9" />
              <stop offset="100%" stopColor="var(--tree-ground)" stopOpacity="0" />
            </radialGradient>
          </defs>

          <Ground tree={tree} zoom={zoom} />

          {/* The wood. Each limb is one tapering shape drawn through its commits, starting at
              the commit it grew out of, rather than a chain of strokes with a kink at every
              commit -- which is what made the first drawings look like bent wire. Thickest
              first, so a twig lies over the limb it left. */}
          {chains.map(({ limb, hashes }) => {
            const pts = hashes
              .map((h) => at(h))
              .filter((p): p is NonNullable<typeof p> => p !== null)
              .map((p) => ({
                x: p.sx,
                y: p.sy,
                w: thickness(p.weight, tree.scale) * Math.min(1.5, Math.max(0.5, zoom)),
              }));
            if (pts.length < 2) return null;
            // The first hash is the commit this limb grew out of, which is on the lit path
            // for every limb leaving it; what makes *this* limb part of the path is its own
            // wood being on it.
            const on = hashes.slice(1).some((h) => lit.has(h));
            return (
              <path
                key={`wood-${limb}`}
                data-limb={limb}
                d={woodOutline(pts, steps)}
                fill={woodColor(tree.places.get(hashes[0]!)?.weight ?? 1)}
                stroke="var(--tree-sky)"
                strokeWidth={0.8}
                opacity={dim && !on ? 0.28 : 1}
              />
            );
          })}

          {/* A merge: the limb that was joined back on, drawn as a thin tendril so the wood
              still reads as the way the work went. */}
          {tree.joins.map((j) => {
            const from = at(j.from);
            const to = at(j.to);
            if (!from || !to) return null;
            return (
              <path
                key={`join-${j.from}-${j.to}`}
                d={curveThrough([
                  { x: from.sx, y: from.sy },
                  { x: (from.sx + to.sx) / 2, y: Math.min(from.sy, to.sy) - 6 },
                  { x: to.sx, y: to.sy },
                ])}
                stroke={limbColor(j.limb)}
                strokeWidth={1.4}
                strokeDasharray="4 5"
                strokeLinecap="round"
                fill="none"
                opacity={dim ? 0.22 : 0.5}
              />
            );
          })}

          {/* Foliage. A few leaves at every branch tip, in that branch's colour, so the thing
              that tells one branch from another is the part of a tree that actually differs. */}
          {commits.map((c) => {
            const p = at(c.hash);
            if (!p || !p.tip) return null;
            const young = c.refs.length > 0;
            const scale = Math.max(0.6, Math.min(1.4, zoom));
            const fade = dim && !lit.has(c.hash) ? 0.28 : 1;
            return (
              <g key={`leaf-${c.hash}`}>
                {[-0.62, 0, 0.62].map((turn, i) => (
                  <LeafMark
                    key={i}
                    x={p.sx}
                    y={p.sy}
                    angle={p.angle + turn}
                    scale={scale * (i === 1 ? 1 : 0.82)}
                    color={young ? "var(--tree-leaf-young)" : limbColor(p.limb)}
                    opacity={fade * (i === 1 ? 1 : 0.88)}
                  />
                ))}
              </g>
            );
          })}

          {commits.map((c) => {
            const p = at(c.hash);
            if (!p) return null;
            const merge = c.parents.length > 1;
            const named = c.refs.length > 0;
            const active = c.hash === selected;
            const color = limbColor(p.limb);
            // A commit in the middle of a straight run is a speck on the bark, not a bead on a
            // chain: a hundred ringed dots down a limb read as a zip fastener and hide the
            // shape the picture exists to show. The ones that mean something -- a merge, a
            // branch tip, anything with a name on it -- are drawn properly.
            const marked = merge || p.tip || named || active;
            const r = (p.tip ? 3.6 : merge ? 4.6 : 1.7) * Math.max(0.8, Math.min(1.3, zoom));
            return (
              <g key={c.hash} opacity={dim && !lit.has(c.hash) ? 0.35 : 1}>
                {/* A generous invisible target: the dots are small on purpose, but clicking one
                    must not be a test of aim. */}
                <circle
                  cx={p.sx}
                  cy={p.sy}
                  r={Math.max(9, 11 * zoom)}
                  fill="transparent"
                  className="cursor-pointer"
                  onClick={() => setSelected(c.hash)}
                  onMouseEnter={() => setHovered(c.hash)}
                  onMouseLeave={() => setHovered((h) => (h === c.hash ? null : h))}
                />
                {active && (
                  <circle cx={p.sx} cy={p.sy} r={r + 7} fill="none" stroke="var(--accent)" strokeWidth={2} />
                )}
                <circle
                  cx={p.sx}
                  cy={p.sy}
                  r={r}
                  fill={merge ? "var(--tree-sky)" : marked ? color : "var(--tree-sky)"}
                  stroke={merge ? color : "var(--tree-sky)"}
                  strokeWidth={merge ? 2.2 : marked ? 1 : 0}
                  opacity={marked ? 1 : 0.4}
                  pointerEvents="none"
                />
              </g>
            );
          })}

          {/* Names where they point, on the side the limb leans. */}
          {labels.map(({ commit, limb, x, y, left }) => (
            <g key={`label-${commit.hash}`} opacity={dim && !lit.has(commit.hash) ? 0.35 : 1}>
              <text
                x={left ? x - 11 : x + 11}
                y={y}
                textAnchor={left ? "end" : "start"}
                fill={limbColor(limb)}
                fontSize={11.5}
                fontWeight={600}
                stroke="var(--tree-sky)"
                strokeWidth={3}
                paintOrder="stroke"
                pointerEvents="none"
              >
                {commit.refs[0]}
                {commit.refs.length > 1 ? ` +${commit.refs.length - 1}` : ""}
              </text>
            </g>
          ))}
        </svg>
      </div>

      {/* One strip below, not a panel beside: the tree keeps the full width it needs. */}
      <div className="min-h-[104px] shrink-0 border-t border-border bg-surface px-3 py-2">
        {detailError ? (
          <ErrorNotice error={detailError} compact />
        ) : !shown ? (
          <p className="flex items-center gap-2 text-base text-muted">
            <Leaf size={15} aria-hidden className="text-[var(--tree-leaf)]" />
            Point at a commit to see what it is. Click one to light up the path it grew along and open its details.
          </p>
        ) : (
          <div className="flex gap-4">
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-medium">{shown.subject}</p>
              <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                <code className="rounded-sm bg-surface-2 px-1.5 py-0.5 font-mono text-xs">{shown.shortHash}</code>
                <span>{shown.authorName}</span>
                <span title={absoluteTime(shown.authorTime)}>{relativeTime(shown.authorTime)}</span>
                {shown.parents.length > 1 && <Badge tone="accent">Merge</Badge>}
                {shownPlace && (
                  <span>
                    {shownPlace.depth === 0
                      ? "the root of this history"
                      : `${shownPlace.depth} commit${shownPlace.depth === 1 ? "" : "s"} along the branch`}
                  </span>
                )}
                {shownPlace && shownPlace.weight > 1 && (
                  <span>
                    {shownPlace.weight - 1} grew from here{shownPlace.tips > 1 ? ` on ${shownPlace.tips} branches` : ""}
                  </span>
                )}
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
          <Button className="mt-1.5" size="sm" variant="ghost" icon={<GitMerge size={14} />} onClick={() => setLimit((l) => l + PAGE)}>
            Grow the older commits
          </Button>
        )}
      </div>
    </div>
  );
}

/** The ground each root stands in: a soft patch under the oldest commit of every history. */
function Ground({ tree, zoom }: { tree: TreeLayout; zoom: number }) {
  const roots = useMemo(
    () => [...tree.places.values()].filter((p) => p.depth === 0 && p.parent === null),
    [tree],
  );
  return (
    <g aria-hidden>
      {roots.map((p, i) => (
        <ellipse
          key={i}
          cx={PAD + p.x * zoom}
          cy={PAD + p.y * zoom + 6}
          rx={Math.max(48, 90 * zoom)}
          ry={Math.max(9, 16 * zoom)}
          fill="url(#gp-tree-ground)"
        />
      ))}
    </g>
  );
}

/** One leaf, drawn as two arcs meeting at a point, pointing the way the limb was growing. */
function LeafMark({
  x,
  y,
  angle,
  scale,
  color,
  opacity,
}: {
  x: number;
  y: number;
  angle: number;
  scale: number;
  color: string;
  opacity: number;
}) {
  const len = 17 * scale;
  const w = 6.8 * scale;
  const deg = (angle * 180) / Math.PI;
  return (
    <g transform={`translate(${x} ${y}) rotate(${deg})`} opacity={opacity} pointerEvents="none" aria-hidden>
      <path d={`M0 0Q${len * 0.55} ${-w} ${len} 0Q${len * 0.55} ${w} 0 0Z`} fill={color} opacity={0.92} />
      <path d={`M0 0L${len} 0`} stroke="var(--tree-sky)" strokeWidth={0.8 * scale} opacity={0.6} />
    </g>
  );
}
