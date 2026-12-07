import { ChevronDown, ChevronRight, Folder, FolderOpen, Link2 } from "lucide-react";
import { cx } from "./cx";
import { fileLook, toneClass } from "@/lib/fileIcon";

/**
 * The icon for one entry in a file tree: a folder, a link, or the icon for that
 * file's format. Colour follows the format, but the shape carries the meaning,
 * so the icon still reads in a colour-blind or monochrome view.
 */
export function FileGlyph({ name, dir, open, link, size = 14, className }: { name: string; dir?: boolean; open?: boolean; link?: boolean; size?: number; className?: string }) {
  if (dir) {
    const Icon = open ? FolderOpen : Folder;
    return <Icon size={size} aria-hidden className={cx("shrink-0 text-file-folder", className)} />;
  }
  if (link) return <Link2 size={size} aria-hidden className={cx("shrink-0 text-faint", className)} />;
  const { Icon, tone } = fileLook(name);
  return <Icon size={size} aria-hidden className={cx("shrink-0", toneClass(tone), className)} />;
}

/** The twisty in front of a folder; files get an empty space of the same width. */
export function TreeCaret({ open, hidden }: { open: boolean; hidden: boolean }) {
  if (hidden) return <span className="inline-block w-3.5 shrink-0" />;
  const Icon = open ? ChevronDown : ChevronRight;
  return <Icon size={14} aria-hidden className="shrink-0 text-faint" />;
}
