import { useCallback } from "react";
import type { UndoPoint } from "@/bindings/UndoPoint";
import { useOfferUndo } from "@/features/undo/useOfferUndo";
import { toAppError } from "@/lib/errors";
import { useStore } from "@/store/AppStore";

/**
 * Runs merge / rebase / cherry-pick / revert / continue. When Git stops for conflicts that is an
 * expected pause, not a failure: we say so and take the user to Changes to resolve them. When the
 * operation hands back an undo point, the success toast carries an Undo button.
 */
export function useIntegrate() {
  const { activeRepo, settings, run, notify, setSection } = useStore();
  const offerUndo = useOfferUndo();
  return useCallback(
    async (label: string, fn: () => Promise<UndoPoint | null | void>, success: string) => {
      const repoId = activeRepo?.id;
      try {
        const out = await run(label, fn, { rethrow: true, quiet: true });
        if (out && repoId != null) offerUndo(repoId, out, success);
        else if (settings?.successNotifications !== false) notify({ tone: "success", title: success });
        return true;
      } catch (e) {
        const err = toAppError(e);
        if (err.kind === "conflict") {
          notify({ tone: "info", title: `${label} paused for conflicts`, body: "Resolve the conflicted files in Changes, mark them resolved, then choose Continue." });
          setSection("changes");
        } else if (err.kind !== "cancelled") {
          notify({ tone: "error", title: `${label} failed`, error: err });
        }
        return false;
      }
    },
    [activeRepo, settings, run, notify, setSection, offerUndo],
  );
}
