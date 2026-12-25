use tauri::State;

use super::changes::{repo, require_confirmation};
use super::ctx;
use crate::error::AppResult;
use crate::git::diff::FileDiff;
use crate::git::log::{CommitDetail, LogPage, LogQuery};
use crate::git::preview::{IntegrateKind, IntegratePreview};
use crate::git::repo::SequenceAction;
use crate::git::undo::{UndoMode, UndoOp, UndoPoint};
use crate::git::Repo;
use crate::state::AppState;

#[tauri::command]
pub async fn log_get(state: State<'_, AppState>, id: i64, query: LogQuery) -> AppResult<LogPage> {
    repo!(state, id, git, root, r);
    r.log(&query).await
}

#[tauri::command]
pub async fn commit_get(
    state: State<'_, AppState>,
    id: i64,
    hash: String,
) -> AppResult<CommitDetail> {
    repo!(state, id, git, root, r);
    r.commit_detail(&hash).await
}

#[tauri::command]
pub async fn commit_diff_file(
    state: State<'_, AppState>,
    id: i64,
    hash: String,
    path: String,
    orig_path: Option<String>,
) -> AppResult<FileDiff> {
    repo!(state, id, git, root, r);
    r.commit_file_diff(&hash, &path, orig_path.as_deref()).await
}

#[tauri::command]
pub async fn commit_revert(state: State<'_, AppState>, id: i64, hash: String) -> AppResult<()> {
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    r.revert(&hash).await
}

#[tauri::command]
pub async fn commit_cherry_pick(
    state: State<'_, AppState>,
    id: i64,
    hash: String,
) -> AppResult<Option<UndoPoint>> {
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    let mark = r
        .undo_mark(
            UndoOp::CherryPick,
            &format!("the cherry-pick of {}", short(&hash)),
        )
        .await?;
    finish(&r, mark, r.cherry_pick(&hash).await).await
}

/// After an operation that moves the branch: the undo point when it finished, the error (with
/// the mark's backup dropped if nothing moved) when it didn't.
pub(crate) async fn finish(
    r: &Repo<'_>,
    mark: Option<crate::git::undo::UndoMark>,
    done: AppResult<()>,
) -> AppResult<Option<UndoPoint>> {
    match done {
        Ok(()) => Ok(r.undo_finish(mark, UndoMode::Keep).await),
        Err(e) => {
            r.undo_abandon(mark).await;
            Err(e)
        }
    }
}

fn short(hash: &str) -> &str {
    hash.get(..7).unwrap_or(hash)
}

#[tauri::command]
pub async fn branch_merge(
    state: State<'_, AppState>,
    id: i64,
    branch: String,
) -> AppResult<Option<UndoPoint>> {
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    let mark = r
        .undo_mark(UndoOp::Merge, &format!("the merge of {branch}"))
        .await?;
    finish(&r, mark, r.merge(&branch).await).await
}

/// What merging `other` in, or rebasing onto it, would do. Reads only.
#[tauri::command]
pub async fn integrate_preview(
    state: State<'_, AppState>,
    id: i64,
    other: String,
    kind: IntegrateKind,
) -> AppResult<IntegratePreview> {
    repo!(state, id, git, root, r);
    r.integrate_preview(&other, kind).await
}

/// Puts the branch back where an operation found it, if it is still where the operation left
/// it. Moves the branch (with the files, for a merge, pull, rebase or hard reset), so the UI
/// confirms first.
#[tauri::command]
pub async fn undo_operation(
    state: State<'_, AppState>,
    id: i64,
    backup: String,
    branch: String,
    after: String,
    mode: UndoMode,
    confirmed: bool,
) -> AppResult<crate::git::rewrite::Backup> {
    require_confirmation(confirmed)?;
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    r.undo(&backup, &branch, &after, mode).await
}

/// Rewrites the current branch's history; the UI must confirm first.
#[tauri::command]
pub async fn branch_rebase(
    state: State<'_, AppState>,
    id: i64,
    onto: String,
    confirmed: bool,
) -> AppResult<Option<UndoPoint>> {
    require_confirmation(confirmed)?;
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    let mark = r
        .undo_mark(UndoOp::Rebase, &format!("the rebase onto {onto}"))
        .await?;
    finish(&r, mark, r.rebase(&onto).await).await
}

/// Continue / skip / abort the operation in progress. Abort and skip discard work, so they need confirmation.
#[tauri::command]
pub async fn sequence_run(
    state: State<'_, AppState>,
    id: i64,
    action: SequenceAction,
    confirmed: bool,
) -> AppResult<()> {
    if action != SequenceAction::Continue {
        require_confirmation(confirmed)?;
    }
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    r.sequence(action).await
}

#[tauri::command]
pub async fn file_blame(
    state: State<'_, AppState>,
    id: i64,
    path: String,
    rev: Option<String>,
) -> AppResult<crate::git::explore::BlameResult> {
    repo!(state, id, git, root, r);
    r.blame(&path, rev.as_deref()).await
}

#[tauri::command]
pub async fn compare_files(
    state: State<'_, AppState>,
    id: i64,
    base: String,
    head: String,
    three_dot: bool,
) -> AppResult<Vec<crate::git::log::CommitFile>> {
    repo!(state, id, git, root, r);
    r.compare_files(&base, &head, three_dot).await
}

#[tauri::command]
pub async fn compare_file_diff(
    state: State<'_, AppState>,
    id: i64,
    base: String,
    head: String,
    three_dot: bool,
    path: String,
    orig_path: Option<String>,
) -> AppResult<crate::git::diff::FileDiff> {
    repo!(state, id, git, root, r);
    r.compare_file_diff(&base, &head, three_dot, &path, orig_path.as_deref())
        .await
}

#[tauri::command]
pub async fn conflict_resolve_block(
    state: State<'_, AppState>,
    id: i64,
    path: String,
    index: u32,
    choice: crate::git::rewrite::ConflictChoice,
) -> AppResult<u32> {
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    Ok(r.conflict_resolve_block(&path, index as usize, choice)
        .await? as u32)
}

/// Applies an AI suggestion the user accepted to one conflict block. Returns the blocks still left.
#[tauri::command]
pub async fn conflict_apply_text(
    state: State<'_, AppState>,
    id: i64,
    path: String,
    index: u32,
    expected: String,
    text: String,
) -> AppResult<u32> {
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    Ok(
        r.conflict_apply_text(&path, index as usize, &expected, &text)
            .await? as u32,
    )
}

#[tauri::command]
pub async fn conflict_take_side(
    state: State<'_, AppState>,
    id: i64,
    path: String,
    current: bool,
) -> AppResult<()> {
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    r.conflict_take_side(&path, current).await
}

/// Commits after `base` (null = all), oldest first, for the Edit commits dialog.
#[tauri::command]
pub async fn rebase_commits(
    state: State<'_, AppState>,
    id: i64,
    base: Option<String>,
) -> AppResult<Vec<crate::git::rewrite::RebaseCommit>> {
    repo!(state, id, git, root, r);
    r.rebase_commits(base.as_deref()).await
}

#[tauri::command]
pub async fn rebase_interactive(
    state: State<'_, AppState>,
    id: i64,
    base: Option<String>,
    steps: Vec<crate::git::rewrite::RebaseStep>,
    confirmed_pushed: bool,
) -> AppResult<crate::git::rewrite::Backup> {
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    r.rebase_interactive(base.as_deref(), &steps, confirmed_pushed)
        .await
}

/// Moves the current branch to `target`; a backup is made first. Hard resets need `confirmed`.
#[tauri::command]
pub async fn branch_reset(
    state: State<'_, AppState>,
    id: i64,
    target: String,
    mode: crate::git::rewrite::ResetMode,
    confirmed: bool,
) -> AppResult<Option<UndoPoint>> {
    if mode == crate::git::rewrite::ResetMode::Hard {
        require_confirmation(confirmed)?;
    }
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    r.reset_undoable(&target, mode).await
}

/// Where HEAD pointed recently (newest first), with commits no branch keeps marked as lost.
#[tauri::command]
pub async fn reflog_list(
    state: State<'_, AppState>,
    id: i64,
    limit: u32,
) -> AppResult<Vec<crate::git::reflog::ReflogEntry>> {
    repo!(state, id, git, root, r);
    r.reflog(limit).await
}

#[tauri::command]
pub async fn backup_list(
    state: State<'_, AppState>,
    id: i64,
) -> AppResult<Vec<crate::git::rewrite::Backup>> {
    repo!(state, id, git, root, r);
    r.backups().await
}

#[tauri::command]
pub async fn backup_restore(
    state: State<'_, AppState>,
    id: i64,
    name: String,
    confirmed: bool,
) -> AppResult<()> {
    require_confirmation(confirmed)?;
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    r.backup_restore(&name).await
}

#[tauri::command]
pub async fn backup_delete(
    state: State<'_, AppState>,
    id: i64,
    name: String,
    confirmed: bool,
) -> AppResult<()> {
    require_confirmation(confirmed)?;
    repo!(state, id, git, root, r);
    r.backup_delete(&name).await
}

/// Every commit that touched one file, newest first, with the name it had then.
#[tauri::command]
pub async fn file_timeline(
    state: State<'_, AppState>,
    id: i64,
    path: String,
    limit: u32,
) -> AppResult<crate::git::timeline::FileTimeline> {
    repo!(state, id, git, root, r);
    r.file_timeline(&path, limit).await
}

/// Commits on this branch whose message credits an agent, and what each would become.
#[tauri::command]
pub async fn credit_scan(
    state: State<'_, AppState>,
    id: i64,
    base: Option<String>,
) -> AppResult<crate::git::attribution::CreditSweep> {
    repo!(state, id, git, root, r);
    r.credit_scan(base.as_deref()).await
}

/// Takes the agent credit lines out of the chosen commits' messages. History rewriting: a
/// backup ref is made first, and already-pushed commits need `confirmed_pushed`.
#[tauri::command]
pub async fn credit_strip(
    state: State<'_, AppState>,
    id: i64,
    base: Option<String>,
    hashes: Vec<String>,
    confirmed_pushed: bool,
) -> AppResult<crate::git::rewrite::Backup> {
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    r.credit_strip(base.as_deref(), &hashes, confirmed_pushed)
        .await
}

/// Who the commits behind a file's lines say wrote them: a person, or an agent.
#[tauri::command]
pub async fn file_attribution(
    state: State<'_, AppState>,
    id: i64,
    path: String,
) -> AppResult<crate::git::attribution::FileAttribution> {
    repo!(state, id, git, root, r);
    r.file_attribution(&path).await
}
