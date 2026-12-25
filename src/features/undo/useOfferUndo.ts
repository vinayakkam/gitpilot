import { useCallback } from "react";
import type { UndoPoint } from "@/bindings/UndoPoint";
import { useStore } from "@/store/AppStore";
import { askUndo } from "./undoStore";

/**
 * After a pull, merge, rebase, cherry-pick or reset: a success toast with an Undo button. The
 * toast always shows, whatever the success-notification setting, because it is the quick way
 * back; the slow way is the backup under Branches → Recover, which is there either way.
 */
export function useOfferUndo() {
  const { notify } = useStore();
  return useCallback(
    (repoId: number, point: UndoPoint, title: string) =>
      notify({
        tone: "success",
        title,
        body: `Changed your mind? Undo puts ${point.branch} back where it was.`,
        action: { label: "Undo", run: () => askUndo({ repoId, point }) },
      }),
    [notify],
  );
}
