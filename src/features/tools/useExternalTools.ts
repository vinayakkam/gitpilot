import { useCallback, useMemo } from "react";
import { api } from "@/lib/api";
import { isDocument } from "@/lib/documents";
import { toAppError } from "@/lib/errors";
import { useStore } from "@/store/AppStore";

/** Opens the active repository (or one of its files) in the editor or its own viewer, or a terminal there. */
export function useExternalTools() {
  const { activeRepo, notify } = useStore();
  const id = activeRepo?.id;
  const editor = useCallback(
    (path: string | null = null, line: number | null = null) => {
      if (id == null) return;
      api.editorOpen(id, path, line).catch((e) => notify({ tone: "error", title: "Couldn't open the editor", error: toAppError(e) }));
    },
    [id, notify],
  );
  /** A file where it belongs: a PDF or a picture in its own viewer, anything else in the editor. */
  const openFile = useCallback(
    (path: string, line: number | null = null) => {
      if (id == null) return;
      if (!isDocument(path)) return editor(path, line);
      api.fileOpenDefault(id, path).catch((e) => notify({ tone: "error", title: "Couldn't open the file", error: toAppError(e) }));
    },
    [id, editor, notify],
  );
  const terminal = useCallback(() => {
    if (id == null) return;
    api.terminalOpen(id).catch((e) => notify({ tone: "error", title: "Couldn't open a terminal", error: toAppError(e) }));
  }, [id, notify]);
  return useMemo(() => ({ editor, openFile, terminal }), [editor, openFile, terminal]);
}
