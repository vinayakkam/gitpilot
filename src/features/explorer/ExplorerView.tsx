import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ChevronRight,
  Copy,
  ExternalLink,
  FileSearch,
  FolderTree,
  History,
  ListCollapse,
  PenLine,
  RefreshCw,
} from "lucide-react";
import type { TreeEntry } from "@/bindings/TreeEntry";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Menu, useMenu, type MenuItem } from "@/components/ui/Menu";
import { EmptyState, ErrorNotice } from "@/components/ui/Misc";
import { SearchField } from "@/components/ui/SearchField";
import { Spinner } from "@/components/ui/Spinner";
import { Segmented } from "@/components/ui/Segmented";
import { Splitter, usePanelWidth } from "@/components/ui/Splitter";
import { FileGlyph, TreeCaret } from "@/components/ui/FileGlyph";
import { StatusGlyph } from "@/components/ui/StatusGlyph";
import { cx } from "@/components/ui/cx";
import { useExternalTools } from "@/features/tools/useExternalTools";
import { api } from "@/lib/api";
import type { AppError } from "@/bindings/AppError";
import { isDocument, viewerName } from "@/lib/documents";
import { toAppError } from "@/lib/errors";
import { splitPath } from "@/lib/format";
import { useStore } from "@/store/AppStore";
import { AttributionPanel } from "./AttributionPanel";
import { changedTree, changeIndex, changeTone } from "./changes";
import { LivePanel } from "./LivePanel";
import { agentColour, agentFor, useLiveWatch, writerFor } from "./useLiveWatch";
import { Avatar } from "./LivePanel";
import { takeBurnRequest, TOKEN_BURNER_EVENT } from "@/features/fun/burnTokens";
import { FileHistoryPanel } from "./FileHistoryPanel";

/** Bytes, in the units a person reads rather than the ones a computer stores. */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["kB", "MB", "GB", "TB"];
  let n = bytes / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  return `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}

interface Row {
  entry: TreeEntry;
  depth: number;
}

/** A folder's children, or the error that came back when we asked for them. */
interface Loaded {
  entries?: TreeEntry[];
  error?: AppError;
}

export function ExplorerView() {
  const { activeRepo, status, revision, notify, setHistoryPath, setSection, settings } = useStore();
  const { editor, openFile } = useExternalTools();
  const id = activeRepo?.id;
  const [folders, setFolders] = useState<Record<string, Loaded>>({});
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<TreeEntry | null>(null);
  const [filter, setFilter] = useState("");
  /** All files, or only what changed. The Changed view starts with every folder open. */
  const [view, setView] = useState<"all" | "changed">("all");
  const [shut, setShut] = useState<Set<string>>(() => new Set());
  const [tab, setTab] = useState<"history" | "who" | "live">("history");
  /** Token burner mode: Files gets a Live tab and marks the files being written. */
  const burner = !!settings?.tokenBurner;
  const live = useLiveWatch(id, burner, revision);
  const writer = writerFor(live.agents);
  /** The file the Live tab shows; null follows the agent. */
  const [liveFocus, setLiveFocus] = useState<string | null>(null);

  // Asked for from the palette or Settings: open on the Live tab, following the agent.
  useEffect(() => {
    if (!burner) return;
    const go = () => {
      takeBurnRequest();
      setTab("live");
      setSelected(null);
      setLiveFocus(null);
    };
    if (takeBurnRequest()) go();
    window.addEventListener(TOKEN_BURNER_EVENT, go);
    return () => window.removeEventListener(TOKEN_BURNER_EVENT, go);
  }, [burner]);
  useEffect(() => {
    if (!burner && tab === "live") setTab("history");
  }, [burner, tab]);

  /** Folders holding a file being written right now. */
  const hotFolders = useMemo(() => {
    const out = new Set<string>();
    if (!burner) return out;
    for (const f of live.files) {
      if (!live.hot(f.path)) continue;
      const parts = f.path.split("/");
      for (let i = 1; i < parts.length; i++) out.add(parts.slice(0, i).join("/"));
    }
    return out;
  }, [burner, live]);
  const [width, setWidth] = usePanelWidth("explorer", 380, 240, 680);
  const menu = useMenu();
  const [menuFor, setMenuFor] = useState<TreeEntry | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  /** The working-tree change, if any, that Changes would show for a path, and per folder how many. */
  const index = useMemo(() => changeIndex(status?.files ?? []), [status]);
  const changeFor = index.byPath;
  const changed = useMemo(() => changedTree(index), [index]);
  const changedCount = index.byPath.size;

  const load = useCallback(
    async (key: string) => {
      if (id == null) return;
      try {
        const entries = await api.treeList(id, key === "" ? null : key);
        setFolders((f) => ({ ...f, [key]: { entries } }));
      } catch (e) {
        setFolders((f) => ({ ...f, [key]: { error: toAppError(e) } }));
      }
    },
    [id],
  );

  // Reload every folder that is open: after a commit, a pull, or a file being written.
  useEffect(() => {
    if (id == null) return;
    setFolders({});
    const keys = ["", ...open];
    for (const k of keys) void load(k);
    // `open` is deliberately not a dependency: expanding a folder loads just that one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, revision, load]);

  const toggle = useCallback(
    (entry: TreeEntry) => {
      if (view === "changed") {
        setShut((cur) => {
          const next = new Set(cur);
          if (!next.delete(entry.path)) next.add(entry.path);
          return next;
        });
        return;
      }
      setOpen((cur) => {
        const next = new Set(cur);
        if (next.has(entry.path)) {
          next.delete(entry.path);
        } else {
          next.add(entry.path);
          if (!folders[entry.path]) void load(entry.path);
        }
        return next;
      });
    },
    [folders, load, view],
  );
  const isOpenDir = useCallback((path: string) => (view === "changed" ? !shut.has(path) : open.has(path)), [view, shut, open]);

  // The visible rows, flattened depth-first, so one list handles keyboard navigation.
  //
  // While filtering, a folder is kept only if something inside it matches: a filter that left
  // every folder standing was a list of folders with the files hidden, which answered nothing.
  const needle = filter.trim().toLowerCase();
  const rows = useMemo(() => {
    const out: Row[] = [];
    const matches = (e: TreeEntry) => !needle || e.name.toLowerCase().includes(needle);
    const walk = (key: string, depth: number): boolean => {
      let any = false;
      const start = out.length;
      const kids = view === "changed" ? (changed[key] ?? []) : (folders[key]?.entries ?? []);
      for (const entry of kids) {
        if (entry.dir) {
          const mark = out.length;
          out.push({ entry, depth });
          const inside = isOpenDir(entry.path) ? walk(entry.path, depth + 1) : false;
          if (needle && !inside && !matches(entry)) out.splice(mark, out.length - mark);
          else any = true;
        } else if (matches(entry)) {
          out.push({ entry, depth });
          any = true;
        }
      }
      return any || out.length > start;
    };
    walk("", 0);
    return out;
  }, [folders, needle, view, changed, isOpenDir]);

  const activate = useCallback(
    (entry: TreeEntry) => {
      setSelected(entry);
      if (entry.dir) toggle(entry);
      else if (tab === "live") setLiveFocus(entry.path);
    },
    [toggle, tab],
  );

  const collapseAll = () => {
    setOpen(new Set());
    setFilter("");
  };

  const itemsFor = useCallback(
    (entry: TreeEntry): MenuItem[] => [
      ...(!entry.dir && isDocument(entry.path)
        ? [{ label: `Open in ${viewerName(entry.path)}`, icon: <ExternalLink size={14} />, onSelect: () => openFile(entry.path) } satisfies MenuItem]
        : []),
      {
        label: entry.dir ? "Open folder in editor" : "Open in editor",
        icon: <ExternalLink size={14} />,
        onSelect: () => editor(entry.dir ? null : entry.path),
      },
      {
        label: "See this file's history",
        icon: <History size={14} />,
        disabled: entry.dir,
        onSelect: () => {
          setSelected(entry);
          setTab("history");
        },
      },
      {
        label: "Who wrote it",
        icon: <FileSearch size={14} />,
        disabled: entry.dir,
        onSelect: () => {
          setSelected(entry);
          setTab("who");
        },
      },
      {
        label: "Filter History to this path",
        icon: <FileSearch size={14} />,
        onSelect: () => {
          setHistoryPath(entry.dir ? `${entry.path}/` : entry.path);
          setSection("history");
        },
      },
      { type: "separator" },
      {
        label: "Copy path",
        icon: <Copy size={14} />,
        onSelect: () => {
          void navigator.clipboard
            .writeText(entry.path)
            .then(() => notify({ tone: "success", title: "Path copied" }))
            .catch(() => notify({ tone: "error", title: "Couldn't copy the path" }));
        },
      },
      {
        label: "Copy name",
        icon: <Copy size={14} />,
        onSelect: () => {
          void navigator.clipboard
            .writeText(entry.name)
            .then(() => notify({ tone: "success", title: "Name copied" }))
            .catch(() => notify({ tone: "error", title: "Couldn't copy the name" }));
        },
      },
    ],
    [editor, openFile, notify, setHistoryPath, setSection],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = rows.findIndex((r) => r.entry.path === selected?.path);
    const go = (j: number) => {
      const next = rows[Math.min(rows.length - 1, Math.max(0, j))];
      if (next) setSelected(next.entry);
    };
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      go(i + (e.key === "ArrowDown" ? 1 : -1));
    } else if (e.key === "Home") {
      e.preventDefault();
      go(0);
    } else if (e.key === "End") {
      e.preventDefault();
      go(rows.length - 1);
    } else if (e.key === "ArrowRight" && selected?.dir && !isOpenDir(selected.path)) {
      e.preventDefault();
      toggle(selected);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (selected?.dir && isOpenDir(selected.path)) {
        toggle(selected);
      } else if (selected) {
        // Out of a file, or out of a closed folder, means up to the folder holding it.
        const parent = splitPath(selected.path).dir.replace(/\/$/, "");
        const row = rows.find((r) => r.entry.path === parent);
        if (row) setSelected(row.entry);
      }
    } else if (e.key === "Enter" && selected) {
      e.preventDefault();
      if (selected.dir) toggle(selected);
      else openFile(selected.path);
    }
  };

  const root = folders[""];
  let left: ReactNode;
  if (view === "all" && root?.error) left = <ErrorNotice className="m-3" error={root.error} />;
  else if (view === "all" && !root) left = <Spinner label="Reading the folder" />;
  else if (rows.length === 0)
    left = view === "changed" && !needle ? (
      <EmptyState title="Nothing is changed">Every file matches the last commit. Edited, new and deleted files appear here as soon as they change.</EmptyState>
    ) : needle ? (
      <EmptyState title="No matching files">
        Nothing in the folders you have open matches “{filter}”. Open a folder to search inside it.
      </EmptyState>
    ) : (
      <EmptyState title="This folder is empty">There are no files to show.</EmptyState>
    );
  else
    left = (
      <div
        ref={listRef}
        role="tree"
        aria-label="Files in this repository"
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="min-h-0 flex-1 overflow-auto py-1 outline-none"
      >
        {rows.map(({ entry, depth }) => {
          const isOpen = isOpenDir(entry.path);
          const change = changeFor.get(entry.path);
          const inside = entry.dir ? (index.inFolder.get(entry.path) ?? 0) : 0;
          const writing = burner && (entry.dir ? hotFolders.has(entry.path) : live.hot(entry.path));
          const active = selected?.path === entry.path;
          return (
            <div
              key={entry.path}
              role="treeitem"
              aria-level={depth + 1}
              aria-selected={active}
              aria-expanded={entry.dir ? isOpen : undefined}
              onClick={() => activate(entry)}
              onDoubleClick={() => !entry.dir && openFile(entry.path)}
              onContextMenu={(e) => {
                setMenuFor(entry);
                setSelected(entry);
                menu.openAtPointer(e);
              }}
              className={cx(
                "group relative mx-1 flex min-h-[calc(var(--row-h)+2px)] cursor-default items-center gap-1.5 rounded pr-1.5 text-base",
                active ? "bg-selection" : "hover:bg-surface-2",
                entry.ignored && "text-faint",
              )}
              title={entry.ignored ? `${entry.path} — ignored by .gitignore` : entry.path}
            >
              {/* A guide line per level of nesting: without them a deep tree is a wall of
                  names and you lose track of which folder you are inside. */}
              {Array.from({ length: depth }, (_, i) => (
                <span key={i} aria-hidden className="ml-2.5 h-full w-0 shrink-0 border-l border-border/60" />
              ))}
              <span className={cx("flex items-center gap-1.5", depth > 0 ? "ml-1" : "ml-1.5")}>
                <TreeCaret open={isOpen} hidden={!entry.dir} />
                <FileGlyph name={entry.name} dir={entry.dir} open={isOpen} link={entry.link} />
              </span>
              <span className={cx("min-w-0 flex-1 truncate", entry.ignored && "italic", changeTone(change), inside > 0 && "text-modified")}>
                {entry.name}
              </span>
              {writing &&
                (() => {
                  const who = entry.dir ? null : agentFor(entry.path, live.agents);
                  const label = who?.name ?? writer;
                  return (
                    <span
                      title={entry.dir ? `${label} is writing in here` : `${label} is writing this`}
                      aria-label={entry.dir ? `being written in by ${label}` : `being written by ${label}`}
                      className="flex shrink-0 items-center gap-1"
                    >
                      {who ? <Avatar name={who.name} colour={agentColour(who, live.agents)} size={15} /> : null}
                      <PenLine size={13} aria-hidden className="animate-pulse text-accent-text" />
                    </span>
                  );
                })()}
              {inside > 0 && (
                <span
                  className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center gap-0.5 rounded-sm border border-modified/40 px-1 font-mono text-[10px] text-modified"
                  title={`${inside} changed ${inside === 1 ? "file" : "files"} inside`}
                  aria-label={`${inside} changed ${inside === 1 ? "file" : "files"} inside`}
                >
                  <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-modified" />
                  {inside}
                </span>
              )}
              {change ? (
                <StatusGlyph change={change} />
              ) : !entry.tracked && !entry.ignored ? (
                <StatusGlyph change="untracked" />
              ) : null}
              {/* The size is the quietest thing here, so it keeps its column but only shows
                  itself for the row you are on. A size against every name turned the tree into
                  a table of numbers with the shape of the project buried in it. */}
              {entry.size != null && (
                <span
                  className={cx(
                    "w-14 shrink-0 text-right font-mono text-xs tabular-nums text-faint",
                    active ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                  )}
                >
                  {fileSize(entry.size)}
                </span>
              )}
            </div>
          );
        })}
      </div>
    );

  if (!activeRepo) return null;

  const files = rows.filter((r) => !r.entry.dir).length;

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-h-0 flex-col" style={{ width }}>
        <div className="flex items-center gap-1.5 border-b border-border px-2 pt-1.5">
          <Segmented
            size="sm"
            label="Which files to show"
            value={view}
            onChange={(v) => {
              setView(v);
              setShut(new Set());
            }}
            options={[
              { value: "all", label: "All files" },
              { value: "changed", label: changedCount > 0 ? `Changed (${changedCount})` : "Changed" },
            ]}
          />
        </div>
        <div className="flex items-center gap-1.5 border-b border-border px-2 py-1.5">
          <SearchField
            value={filter}
            onChange={setFilter}
            placeholder={view === "changed" ? "Filter the changed files…" : "Filter the open folders…"}
            label="Filter files"
          />
          <IconButton
            label="Collapse every folder"
            icon={<ListCollapse size={14} />}
            disabled={view === "all" && open.size === 0 && !filter}
            onClick={() => {
              if (view === "changed") setShut(new Set(index.inFolder.keys()));
              else collapseAll();
            }}
          />
          <IconButton
            label="Refresh"
            icon={<RefreshCw size={14} />}
            onClick={() => {
              for (const k of ["", ...open]) void load(k);
            }}
          />
        </div>
        {left}
        {/* Only while filtering: the rest of the time the tree says how much is in it. */}
        {needle && (
          <div className="flex shrink-0 items-center gap-2 border-t border-border px-2.5 py-1 text-xs text-faint">
            <FolderTree size={12} aria-hidden />
            <span className="truncate">{files} matching</span>
          </div>
        )}
      </div>
      <Splitter width={width} onChange={setWidth} label="Resize file tree" />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface">
        {selected && !selected.dir ? (
          <div className="flex h-full min-h-0 flex-1 flex-col">
            <div className="@container flex items-center gap-2.5 border-b border-border px-3 py-2">
              <FileGlyph name={selected.name} link={selected.link} size={18} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-md font-medium leading-tight">{selected.name}</span>
                <Crumbs path={selected.path} size={selected.size} />
              </span>
              <Segmented
                value={tab}
                onChange={setTab}
                label="What to show about this file"
                options={[
                  { value: "history", label: "History" },
                  { value: "who", label: "Who wrote it" },
                  ...(burner ? [{ value: "live" as const, label: "Live" }] : []),
                ]}
              />
              {/* One button; at a narrow width it keeps the icon and drops the words, rather
                  than pushing the tabs off the end of the row. */}
              <Button
                size="sm"
                aria-label={isDocument(selected.path) ? `Open in ${viewerName(selected.path)}` : "Open in editor"}
                icon={<ExternalLink size={14} />}
                onClick={() => openFile(selected.path)}
              >
                <span className="hidden @[34rem]:inline">{isDocument(selected.path) ? `Open in ${viewerName(selected.path)}` : "Open in editor"}</span>
              </Button>
            </div>
            <div className="min-h-0 flex-1">
              {tab === "live" && id != null ? (
                <LivePanel repoId={id} live={live} focus={liveFocus ?? selected.path} onFocus={setLiveFocus} />
              ) : tab === "who" ? (
                <AttributionPanel path={selected.path} />
              ) : (
                <FileHistoryPanel path={selected.path} />
              )}
            </div>
          </div>
        ) : burner && id != null ? (
          <LivePanel repoId={id} live={live} focus={liveFocus} onFocus={setLiveFocus} />
        ) : (
          <EmptyState icon={<FileSearch size={22} />} title="Pick a file">
            Its whole history appears here: every commit that changed it, what each one did, and who is credited with
            the lines it has now.
          </EmptyState>
        )}
      </div>
      {menu.at && menuFor && <Menu items={itemsFor(menuFor)} at={menu.at} onClose={menu.close} />}
    </div>
  );
}

/** The folders above a file, so you can see where you are without reading a long mono path. */
function Crumbs({ path, size }: { path: string; size: number | null }) {
  const parts = path.split("/").slice(0, -1);
  return (
    // The line truncates as a whole: truncating each folder separately turned "src › lib" into
    // "s… › l…", which tells you less than nothing.
    <span className="flex min-w-0 items-center gap-0.5 truncate whitespace-nowrap text-xs text-muted" title={path}>
      {parts.map((p, i) => (
        <span key={i} className="flex items-center gap-0.5">
          {i > 0 && <ChevronRight size={10} aria-hidden className="shrink-0 text-faint" />}
          <span>{p}</span>
        </span>
      ))}
      {parts.length === 0 && <span className="text-faint">in the repository root</span>}
      {size != null && <span className="ml-1.5 shrink-0 text-faint">· {fileSize(size)}</span>}
    </span>
  );
}
