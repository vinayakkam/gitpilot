import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ChevronRight,
  Copy,
  ExternalLink,
  FileSearch,
  FolderTree,
  History,
  ListCollapse,
  RefreshCw,
} from "lucide-react";
import type { TreeEntry } from "@/bindings/TreeEntry";
import type { ChangeType } from "@/bindings/ChangeType";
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
import { toAppError } from "@/lib/errors";
import { splitPath } from "@/lib/format";
import { useStore } from "@/store/AppStore";
import { AttributionPanel } from "./AttributionPanel";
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
  const { activeRepo, status, revision, notify, setHistoryPath, setSection } = useStore();
  const { editor } = useExternalTools();
  const id = activeRepo?.id;
  const [folders, setFolders] = useState<Record<string, Loaded>>({});
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<TreeEntry | null>(null);
  const [filter, setFilter] = useState("");
  const [tab, setTab] = useState<"history" | "who">("history");
  const [width, setWidth] = usePanelWidth("explorer", 380, 240, 680);
  const menu = useMenu();
  const [menuFor, setMenuFor] = useState<TreeEntry | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  /** The working-tree change, if any, that Changes would show for a path. */
  const changeFor = useMemo(() => {
    const m = new Map<string, ChangeType>();
    for (const f of status?.files ?? []) m.set(f.path, f.change);
    return m;
  }, [status]);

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
    [folders, load],
  );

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
      for (const entry of folders[key]?.entries ?? []) {
        if (entry.dir) {
          const mark = out.length;
          out.push({ entry, depth });
          const inside = open.has(entry.path) ? walk(entry.path, depth + 1) : false;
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
  }, [folders, open, needle]);

  const activate = useCallback(
    (entry: TreeEntry) => {
      setSelected(entry);
      if (entry.dir) toggle(entry);
    },
    [toggle],
  );

  const collapseAll = () => {
    setOpen(new Set());
    setFilter("");
  };

  const itemsFor = useCallback(
    (entry: TreeEntry): MenuItem[] => [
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
    [editor, notify, setHistoryPath, setSection],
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
    } else if (e.key === "ArrowRight" && selected?.dir && !open.has(selected.path)) {
      e.preventDefault();
      toggle(selected);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (selected?.dir && open.has(selected.path)) {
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
      else editor(selected.path);
    }
  };

  const root = folders[""];
  let left: ReactNode;
  if (root?.error) left = <ErrorNotice className="m-3" error={root.error} />;
  else if (!root) left = <Spinner label="Reading the folder" />;
  else if (rows.length === 0)
    left = needle ? (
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
          const isOpen = open.has(entry.path);
          const change = changeFor.get(entry.path);
          const active = selected?.path === entry.path;
          return (
            <div
              key={entry.path}
              role="treeitem"
              aria-level={depth + 1}
              aria-selected={active}
              aria-expanded={entry.dir ? isOpen : undefined}
              onClick={() => activate(entry)}
              onDoubleClick={() => !entry.dir && editor(entry.path)}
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
              <span className={cx("min-w-0 flex-1 truncate", entry.ignored && "italic")}>{entry.name}</span>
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
        <div className="flex items-center gap-1.5 border-b border-border px-2 py-1.5">
          <SearchField
            value={filter}
            onChange={setFilter}
            placeholder="Filter the open folders…"
            label="Filter files"
          />
          <IconButton
            label="Collapse every folder"
            icon={<ListCollapse size={14} />}
            disabled={open.size === 0 && !filter}
            onClick={collapseAll}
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
      <div className="min-w-0 flex-1 bg-surface">
        {selected && !selected.dir ? (
          <div className="flex h-full min-h-0 flex-col">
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
                ]}
              />
              {/* One button; at a narrow width it keeps the icon and drops the words, rather
                  than pushing the tabs off the end of the row. */}
              <Button
                size="sm"
                aria-label="Open in editor"
                icon={<ExternalLink size={14} />}
                onClick={() => editor(selected.path)}
              >
                <span className="hidden @[34rem]:inline">Open in editor</span>
              </Button>
            </div>
            <div className="min-h-0 flex-1">
              {tab === "history" ? <FileHistoryPanel path={selected.path} /> : <AttributionPanel path={selected.path} />}
            </div>
          </div>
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
