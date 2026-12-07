import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Copy,
  ExternalLink,
  FileSearch,
  History,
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
  const [width, setWidth] = usePanelWidth("explorer", 340, 220, 620);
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
  const rows = useMemo(() => {
    const out: Row[] = [];
    const walk = (key: string, depth: number) => {
      for (const entry of folders[key]?.entries ?? []) {
        if (filter && !entry.name.toLowerCase().includes(filter.toLowerCase()) && !entry.dir) continue;
        out.push({ entry, depth });
        if (entry.dir && open.has(entry.path)) walk(entry.path, depth + 1);
      }
    };
    walk("", 0);
    return out;
  }, [folders, open, filter]);

  const activate = useCallback(
    (entry: TreeEntry) => {
      setSelected(entry);
      if (entry.dir) toggle(entry);
    },
    [toggle],
  );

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
        onSelect: () => setSelected(entry),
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
    ],
    [editor, notify, setHistoryPath, setSection],
  );

  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = rows.findIndex((r) => r.entry.path === selected?.path);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = rows[Math.min(rows.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)))];
      if (next) setSelected(next.entry);
    } else if (e.key === "ArrowRight" && selected?.dir && !open.has(selected.path)) {
      e.preventDefault();
      toggle(selected);
    } else if (e.key === "ArrowLeft" && selected?.dir && open.has(selected.path)) {
      e.preventDefault();
      toggle(selected);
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
    left = filter ? <EmptyState title="No matching files">Nothing here matches “{filter}”.</EmptyState> : <EmptyState title="This folder is empty">There are no files to show.</EmptyState>;
  else
    left = (
      <div
        ref={listRef}
        role="tree"
        aria-label="Files in this repository"
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="min-h-0 flex-1 overflow-auto outline-none"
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
                "group relative flex h-(--row-h) cursor-default items-center gap-1.5 pr-2 text-base",
                active ? "bg-selection" : "hover:bg-surface-2",
                entry.ignored && "text-faint",
              )}
              title={entry.ignored ? `${entry.path} — ignored by .gitignore` : entry.path}
            >
              {/* A guide line per level of nesting: without them a deep tree is a wall of
                  names and you lose track of which folder you are inside. */}
              {Array.from({ length: depth }, (_, i) => (
                <span key={i} aria-hidden className="ml-2 h-full w-0 shrink-0 border-l border-border" />
              ))}
              <span className={cx("ml-2 flex items-center gap-1.5", depth > 0 && "ml-1.5")}>
                <TreeCaret open={isOpen} hidden={!entry.dir} />
                <FileGlyph name={entry.name} dir={entry.dir} open={isOpen} link={entry.link} />
              </span>
              <span className={cx("min-w-0 flex-1 truncate", entry.ignored && "italic")}>{entry.name}</span>
              {!entry.dir && (
                <IconButton
                  label={`Open ${entry.name} in the editor`}
                  icon={<ExternalLink size={13} />}
                  size="sm"
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  onClick={(e) => {
                    e.stopPropagation();
                    editor(entry.path);
                  }}
                />
              )}
              {change ? (
                <StatusGlyph change={change} />
              ) : !entry.tracked && !entry.ignored ? (
                <StatusGlyph change="untracked" />
              ) : null}
              {entry.size != null && <span className="w-14 shrink-0 text-right font-mono text-xs text-faint">{fileSize(entry.size)}</span>}
            </div>
          );
        })}
      </div>
    );

  if (!activeRepo) return null;

  return (
    <div className="flex h-full min-h-0">
      <div className="flex min-h-0 flex-col" style={{ width }}>
        <div className="flex items-center gap-2 border-b border-border px-2 py-1.5">
          <SearchField value={filter} onChange={setFilter} placeholder="Filter this folder…" label="Filter files" />
          <IconButton
            label="Refresh"
            icon={<RefreshCw size={14} />}
            onClick={() => {
              for (const k of ["", ...open]) void load(k);
            }}
          />
        </div>
        {left}
      </div>
      <Splitter width={width} onChange={setWidth} label="Resize file tree" />
      <div className="min-w-0 flex-1 bg-surface">
        {selected && !selected.dir ? (
          <div className="flex h-full min-h-0 flex-col">
            <div className="flex items-center gap-2 border-b border-border px-3 py-2">
              <FileGlyph name={selected.name} link={selected.link} size={15} />
              <span className="min-w-0 flex-1 truncate font-mono text-[12px]" title={selected.path}>
                {selected.path}
              </span>
              {selected.size != null && <span className="shrink-0 text-[11px] text-muted">{fileSize(selected.size)}</span>}
              <Segmented
                value={tab}
                onChange={setTab}
                label="What to show about this file"
                options={[
                  { value: "history", label: "History" },
                  { value: "who", label: "Who wrote it" },
                ]}
              />
              <Button size="sm" icon={<ExternalLink size={14} />} onClick={() => editor(selected.path)}>
                Open in editor
              </Button>
            </div>
            <div className="min-h-0 flex-1">
              {tab === "history" ? <FileHistoryPanel path={selected.path} /> : <AttributionPanel path={selected.path} />}
            </div>
          </div>
        ) : (
          <EmptyState icon={<FileSearch size={22} />} title="Pick a file">
            Its whole history appears here: every commit that changed it, and what each one did.
          </EmptyState>
        )}
      </div>
      {menu.at && menuFor && <Menu items={itemsFor(menuFor)} at={menu.at} onClose={menu.close} />}
    </div>
  );
}
