import type { ChangeType } from "@/bindings/ChangeType";
import type { FileEntry } from "@/bindings/FileEntry";
import type { TreeEntry } from "@/bindings/TreeEntry";

/** Which change wins when a file is both staged and changed again: the one you'd most want to see. */
const RANK: Record<ChangeType, number> = {
  conflicted: 7,
  deleted: 6,
  untracked: 5,
  added: 4,
  renamed: 3,
  copied: 3,
  typeChanged: 2,
  modified: 1,
};

export interface ChangeIndex {
  /** Each changed file's change, as Changes would show it. */
  byPath: Map<string, ChangeType>;
  /** How many changed files each folder holds, at any depth. */
  inFolder: Map<string, number>;
}

export function changeIndex(files: FileEntry[]): ChangeIndex {
  const byPath = new Map<string, ChangeType>();
  for (const f of files) {
    if (f.ignored) continue;
    const had = byPath.get(f.path);
    if (!had || RANK[f.change] > RANK[had]) byPath.set(f.path, f.change);
  }
  const inFolder = new Map<string, number>();
  for (const path of byPath.keys()) {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      inFolder.set(dir, (inFolder.get(dir) ?? 0) + 1);
    }
  }
  return { byPath, inFolder };
}

/**
 * The changed files as a tree of their own, folder by folder, so the Changed view can show every
 * one -- deleted files included, which the folders on disk no longer list -- without opening and
 * reading each folder first. Keys are folder paths, `""` for the root.
 */
export function changedTree(index: ChangeIndex): Record<string, TreeEntry[]> {
  const out: Record<string, TreeEntry[]> = {};
  const add = (parent: string, e: TreeEntry) => (out[parent] ??= []).push(e);
  for (const dir of index.inFolder.keys()) {
    const i = dir.lastIndexOf("/");
    add(i < 0 ? "" : dir.slice(0, i), { name: dir.slice(i + 1), path: dir, dir: true, tracked: true, ignored: false, size: null, link: false });
  }
  for (const [path, change] of index.byPath) {
    const i = path.lastIndexOf("/");
    add(i < 0 ? "" : path.slice(0, i), {
      name: path.slice(i + 1),
      path,
      dir: false,
      tracked: change !== "untracked",
      ignored: false,
      size: null,
      link: false,
    });
  }
  for (const list of Object.values(out)) list.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
  return out;
}

/** The name's colour for a change; the letter beside it says the same, so colour is never alone. */
export function changeTone(c: ChangeType | undefined): string | undefined {
  switch (c) {
    case "added":
    case "untracked":
      return "text-added";
    case "modified":
    case "typeChanged":
      return "text-modified";
    case "deleted":
      return "text-removed line-through";
    case "renamed":
    case "copied":
      return "text-renamed";
    case "conflicted":
      return "text-conflict";
    default:
      return undefined;
  }
}
