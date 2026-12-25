import type { RepoStatus } from "@/bindings/RepoStatus";
import type { UndoPoint } from "@/bindings/UndoPoint";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { api } from "@/lib/api";
import { plural } from "@/lib/format";
import { useStore } from "@/store/AppStore";
import { askUndo, usePendingUndo } from "./undoStore";

/** What coming back means for this operation, in a sentence. */
export function whatComesBack(p: UndoPoint): string {
  const added = plural(p.commits, "commit");
  switch (p.op) {
    case "pull":
      return `The ${added} the pull brought in leave ${p.branch}; they're still on the remote, so you can pull again later.`;
    case "merge":
      return p.commits > 0
        ? `The ${added} the merge brought in leave ${p.branch}; they're still on the branch you merged.`
        : `The merge leaves ${p.branch}.`;
    case "rebase":
      return `The rebased copies leave ${p.branch} and its commits as they were before come back.`;
    case "cherryPick":
      return `The copied commit leaves ${p.branch}; the original is untouched.`;
    case "reset":
      return p.mode === "keep"
        ? "The commits the reset removed come back, and so does the uncommitted work it discarded."
        : "The commits the reset removed come back. Your files aren't touched.";
  }
}

/** The branch matches its remote, so what is being undone may already be pushed. */
function maybePushed(p: UndoPoint, status: RepoStatus | null): boolean {
  if (p.op === "pull" || p.op === "reset") return false;
  const b = status?.branch;
  return !!b?.upstream && b.ahead === 0 && p.commits > 0;
}

/**
 * The confirmation behind every Undo button. Undo only goes ahead if the branch is still where
 * the operation left it, and saves where it is first, so it can itself be undone from Recover.
 */
export function UndoDialog() {
  const pending = usePendingUndo();
  const { activeRepo, status, run, notify } = useStore();
  const p = pending?.point;
  const sameRepo = pending != null && activeRepo?.id === pending.repoId;

  return (
    <ConfirmDialog
      open={pending != null}
      onClose={() => askUndo(null)}
      title={p ? `Undo ${p.what}?` : "Undo?"}
      confirmLabel="Undo"
      onConfirm={async () => {
        if (!pending) return;
        const { repoId, point } = pending;
        await run("Undo", () => api.undoOperation(repoId, point), { rethrow: true });
        notify({ tone: "success", title: `Undid ${point.what}`, body: `Where ${point.branch} was is saved under Branches → Recover, if you change your mind again.` });
      }}
    >
      {p && (
        <div className="flex flex-col gap-2">
          <p>
            <span className="font-mono text-text">{p.branch}</span> goes back to <span className="font-mono text-text">{p.before.slice(0, 7)}</span>, where it was
            before. {whatComesBack(p)}
          </p>
          {p.mode === "keep" && (
            <p>Uncommitted changes in other files stay as they are. If a file you've changed since would be overwritten, GitPilot stops and says so.</p>
          )}
          {sameRepo && maybePushed(p, status) && (
            <p className="text-warning">
              {p.branch} matches {status?.branch.upstream}, so this may already be pushed. Undo changes only this computer; pushing afterwards would need a
              force push.
            </p>
          )}
          {!sameRepo && <p className="text-warning">This was in another repository. GitPilot undoes it there, not in the one you have open.</p>}
          <p className="text-sm">Where {p.branch} is now is saved under Branches → Recover first.</p>
        </div>
      )}
    </ConfirmDialog>
  );
}
