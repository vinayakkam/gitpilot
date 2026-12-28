//! Undo the last operation: pull, merge, rebase, cherry-pick or reset.
//!
//! Before an operation that moves the current branch, [`Repo::undo_mark`] saves where the branch
//! is under `refs/gitpilot/backups/` -- the same backups Recover lists, so an undo is never the
//! only way back. Afterwards [`Repo::undo_finish`] turns that mark into an [`UndoPoint`] when the
//! branch really moved, and throws the backup away when it didn't (an "already up to date" pull
//! leaves nothing to undo and nothing to clutter Recover with).
//!
//! [`Repo::undo`] puts the branch back only if nothing has happened since: the branch must still
//! be exactly where the operation left it. Otherwise undoing would also throw away whatever came
//! after, and that is Recover's job, with the user choosing the point by hand. Where the branch is
//! now is backed up first, so an undo can itself be undone.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::repo::{Repo, RepoState};
use super::rewrite::{Backup, ResetMode};
use super::validate as v;
use crate::error::{AppError, AppResult, ErrorKind};

/// How the branch is put back.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum UndoMode {
    /// `reset --keep`: the files follow the branch back, and uncommitted changes are kept. Git
    /// refuses rather than overwrite a changed file. Used after pull, merge, rebase and
    /// cherry-pick, and after a hard reset (whose saved uncommitted changes are then re-applied).
    Keep,
    /// `reset --soft`: undoes a soft reset. Staged changes become commits again.
    Soft,
    /// `reset --mixed`: undoes a mixed reset. The files were never touched, so nothing is.
    Mixed,
}

impl UndoMode {
    /// The undo for a reset done in `mode`.
    pub fn for_reset(mode: ResetMode) -> Self {
        match mode {
            ResetMode::Soft => UndoMode::Soft,
            ResetMode::Mixed => UndoMode::Mixed,
            ResetMode::Hard => UndoMode::Keep,
        }
    }

    fn flag(self) -> &'static str {
        match self {
            UndoMode::Keep => "--keep",
            UndoMode::Soft => "--soft",
            UndoMode::Mixed => "--mixed",
        }
    }
}

/// The operation an undo point is for, so the question can say what comes back.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum UndoOp {
    Pull,
    Merge,
    Rebase,
    CherryPick,
    Reset,
}

/// Where the branch was before an operation; see [`Repo::undo_mark`].
#[derive(Debug, Clone)]
pub struct UndoMark {
    op: UndoOp,
    backup: Backup,
    branch: String,
    what: String,
}

/// An operation that can be undone, handed to the UI for its Undo button.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UndoPoint {
    pub op: UndoOp,
    /// The backup ref holding where the branch was (`refs/gitpilot/backups/<ms>`).
    pub backup: String,
    /// What was done, for the question: "the merge of feature".
    pub what: String,
    pub branch: String,
    /// The branch's commit before, and after.
    pub before: String,
    pub after: String,
    /// Commits the operation added to the branch, merge commits not counted (for a rebase, the
    /// replayed ones).
    pub commits: u32,
    pub mode: UndoMode,
}

impl Repo<'_> {
    /// Saves where the current branch is before `what` ("the merge of feature"). `None` when
    /// there is no commit yet: an unborn branch has nowhere to go back to.
    pub async fn undo_mark(&self, op: UndoOp, what: &str) -> AppResult<Option<UndoMark>> {
        let st = self.status().await?;
        if st.branch.unborn {
            return Ok(None);
        }
        let branch = st.branch.head.clone().unwrap_or_else(|| "HEAD".into());
        let backup = self
            .backup_at(&format!("before {what} on {branch}"), "HEAD", false)
            .await?;
        Ok(Some(UndoMark {
            op,
            backup,
            branch,
            what: what.to_string(),
        }))
    }

    /// After the operation: an [`UndoPoint`] if the branch moved and the operation finished.
    ///
    /// The backup is deleted when the branch didn't move. It is kept when the operation stopped
    /// part way (conflicts): Abort puts things back by itself, and Recover still has the point.
    pub async fn undo_finish(&self, mark: Option<UndoMark>, mode: UndoMode) -> Option<UndoPoint> {
        let mark = mark?;
        let head = self.head_commit().await;
        // Unmoved and nothing else saved (a hard reset's uncommitted changes would be): nothing
        // to undo, and no reason to keep the backup.
        if head.as_deref() == Some(mark.backup.hash.as_str()) && mark.backup.wip.is_none() {
            let _ = self.backup_delete(&mark.backup.name).await;
            return None;
        }
        let head = head?;
        let finished = matches!(self.status().await.map(|s| s.state), Ok(RepoState::Normal));
        if !finished {
            return None;
        }
        let commits = self
            .read([
                "rev-list",
                "--count",
                "--no-merges",
                &format!("{}..{head}", mark.backup.hash),
            ])
            .await
            .ok()
            .and_then(|s| s.trim().parse().ok())
            .unwrap_or(0);
        Some(UndoPoint {
            op: mark.op,
            backup: mark.backup.name,
            what: mark.what,
            branch: mark.branch,
            before: mark.backup.hash,
            after: head,
            commits,
            mode,
        })
    }

    /// A reset, undoable: [`Repo::reset_to`] already backs the branch up (and a hard reset's
    /// uncommitted changes with it), so that backup is the mark.
    pub async fn reset_undoable(
        &self,
        target: &str,
        mode: ResetMode,
    ) -> AppResult<Option<UndoPoint>> {
        let branch = self
            .status()
            .await?
            .branch
            .head
            .unwrap_or_else(|| "HEAD".into());
        let backup = self.reset_to(target, mode).await?;
        let mark = UndoMark {
            op: UndoOp::Reset,
            backup,
            what: format!("the reset of {branch}"),
            branch,
        };
        Ok(self
            .undo_finish(Some(mark), UndoMode::for_reset(mode))
            .await)
    }

    /// For an operation that failed outright: drop the mark's backup if the branch never moved.
    pub async fn undo_abandon(&self, mark: Option<UndoMark>) {
        let _ = self.undo_finish(mark, UndoMode::Keep).await;
    }

    /// Puts `branch` back where `backup` saved it, if it is still the current branch and still at
    /// `after`.
    /// Returns the backup of where it was, which Recover lists, so this can be undone too.
    pub async fn undo(
        &self,
        backup: &str,
        branch: &str,
        after: &str,
        mode: UndoMode,
    ) -> AppResult<Backup> {
        let after = v::commit_hash(after)?;
        let saved = self
            .backups()
            .await?
            .into_iter()
            .find(|b| b.name == backup)
            .ok_or_else(|| {
                AppError::invalid(
                    "That point isn't saved any more, so it can't be undone from here. Branches → Recover lists the points that are.",
                )
            })?;
        let st = self.status().await?;
        if st.state != RepoState::Normal {
            return Err(AppError::invalid(
                "Finish or abort the merge, rebase or cherry-pick in progress first.",
            ));
        }
        // The same branch, not just the same commit: a branch made at that commit since would
        // otherwise be the one moved back.
        let current = st.branch.head.clone().unwrap_or_else(|| "HEAD".into());
        if current != branch {
            // "HEAD" stands for no branch at all, on either side; never show it as a name.
            let msg = if branch == "HEAD" {
                format!("That ran with no branch checked out, and you're on {current} now. Use Branches → Recover to go back to it.")
            } else if current == "HEAD" {
                format!("You're not on a branch now. Switch back to {branch} to undo there, or use Branches → Recover.")
            } else {
                format!("You're on {current} now, not {branch}. Switch back to {branch} to undo there, or use Branches → Recover.")
            };
            return Err(AppError::invalid(msg));
        }
        let Some(head) = self.head_commit().await else {
            return Err(AppError::invalid(
                "The branch has no commit now, so there's nothing to undo from here. Branches → Recover lists the saved points.",
            ));
        };
        if !head.starts_with(after) && !after.starts_with(head.as_str()) {
            return Err(AppError::invalid(
                "The branch has moved since then (a new commit or another operation), so undoing would lose that too. To go back anyway, use Branches → Recover.",
            ));
        }
        let now = self
            .backup_at(&format!("before undo on {current}"), "HEAD", false)
            .await?;
        let moved = self
            .git
            .run(
                self.path,
                ["reset", "-q", mode.flag(), &saved.hash],
                super::runner::RunOpts::default(),
            )
            .await;
        if let Err(e) = moved {
            let _ = self.backup_delete(&now.name).await;
            return Err(if mode == UndoMode::Keep {
                AppError::new(
                    ErrorKind::LocalChangesWouldBeOverwritten,
                    "You have uncommitted changes in files the undo would change. Commit or stash them, then undo.",
                )
                .with_detail(e.detail.unwrap_or(e.message))
            } else {
                e
            });
        }
        // A hard reset saved the uncommitted changes it threw away; bring them back.
        if let Some(wip) = &saved.wip {
            self.write_text(&["stash", "apply", wip]).await?;
        }
        Ok(now)
    }

    async fn head_commit(&self) -> Option<String> {
        self.read(["rev-parse", "--verify", "--quiet", "HEAD^{commit}"])
            .await
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
    }

    async fn write_text(&self, args: &[&str]) -> AppResult<String> {
        Ok(self
            .git
            .run(self.path, args, super::runner::RunOpts::default())
            .await?
            .text())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_reset_is_undone_with_its_own_kind_of_reset() {
        assert_eq!(UndoMode::for_reset(ResetMode::Soft).flag(), "--soft");
        assert_eq!(UndoMode::for_reset(ResetMode::Mixed).flag(), "--mixed");
        // A hard reset is undone with --keep, never --hard: whatever was changed since stays.
        assert_eq!(UndoMode::for_reset(ResetMode::Hard).flag(), "--keep");
    }
}
