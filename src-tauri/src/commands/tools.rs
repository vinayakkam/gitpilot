use tauri::State;

use crate::editors::{self, EditorInfo};
use crate::error::AppResult;
use crate::git::validate as v;
use crate::state::AppState;

use super::changes::repo;
use super::ctx;
use crate::git::Repo;

/// Code editors found on this machine.
#[tauri::command]
pub fn editor_list(state: State<'_, AppState>) -> Vec<EditorInfo> {
    editors::detect(&state.settings().tools.editor_path)
}

/// Opens the repository, or one of its files at a line, in the chosen editor.
#[tauri::command]
pub fn editor_open(
    state: State<'_, AppState>,
    id: i64,
    path: Option<String>,
    line: Option<u32>,
) -> AppResult<()> {
    let s = state.settings();
    let root = state.repo_path(id)?;
    let file = match &path {
        Some(p) => Some((v::rel_path(p)?, line)),
        None => None,
    };
    editors::open(&s.tools.editor, &s.tools.editor_path, &root, file)
}

/// Opens one of the repository's files in the system's own app for it: a PDF in the PDF reader,
/// a picture in the image viewer. Only document and media types (`editors::is_document`): the
/// default app for a script is the interpreter, and GitPilot never runs a file by opening it.
#[tauri::command]
pub fn file_open_default(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    id: i64,
    path: String,
) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let rel = v::rel_path(&path)?;
    if !editors::is_document(rel) {
        return Err(crate::error::AppError::new(
            crate::error::ErrorKind::InvalidInput,
            "GitPilot opens documents and pictures in their own app; this file opens in your editor.",
        ));
    }
    let root = state.repo_path(id)?;
    let file = root.join(rel);
    if !file.is_file() {
        return Err(crate::error::AppError::new(
            crate::error::ErrorKind::PathNotFound,
            "That file isn't there any more.",
        ));
    }
    // The extension is only a promise when the file is really that file. A symlink (or a folder
    // that is one) can point anywhere, and the system's opener may then pick an app from what it
    // points to; a repository someone else made can contain such a link.
    let inside = match (file.canonicalize(), root.canonicalize()) {
        (Ok(f), Ok(r)) => f.starts_with(&r),
        _ => false,
    };
    let is_link = std::fs::symlink_metadata(&file)
        .map(|m| m.file_type().is_symlink())
        .unwrap_or(true);
    if is_link || !inside {
        return Err(crate::error::AppError::new(
            crate::error::ErrorKind::InvalidInput,
            "That file is a link to somewhere else, so GitPilot won't open it in another app. Open it in your editor instead.",
        ));
    }
    app.opener()
        .open_path(file.display().to_string(), None::<&str>)
        .map_err(|e| {
            crate::error::AppError::new(
                crate::error::ErrorKind::LaunchFailed,
                "There's no app on this computer for that kind of file.",
            )
            .with_detail(e.to_string())
        })
}

/// The coding agents running in this repository right now (Files' live view).
#[tauri::command]
pub async fn agents_running(
    state: State<'_, AppState>,
    id: i64,
) -> AppResult<Vec<crate::agents::RunningAgent>> {
    let root = state.repo_path(id)?;
    tokio::task::spawn_blocking(move || crate::agents::running_in(&root))
        .await
        .map_err(|e| {
            crate::error::AppError::internal("Couldn't read the process list.")
                .with_detail(e.to_string())
        })
}

/// The Claude Code sessions and subagents writing in this repository, with their models, read
/// from Claude Code's own transcripts (Files' live view).
#[tauri::command]
pub async fn agent_writers(
    state: State<'_, AppState>,
    id: i64,
) -> AppResult<Vec<crate::claude_sessions::AgentWriter>> {
    let root = state.repo_path(id)?;
    let Some(claude) = crate::claude_sessions::claude_dir() else {
        return Ok(Vec::new());
    };
    tokio::task::spawn_blocking(move || {
        crate::claude_sessions::writers_in(
            &claude,
            &root,
            std::time::SystemTime::now(),
            crate::claude_sessions::ACTIVE_WINDOW,
        )
    })
    .await
    .map_err(|e| {
        crate::error::AppError::internal("Couldn't read Claude Code's sessions.")
            .with_detail(e.to_string())
    })
}

/// Opens a terminal window in the repository folder.
#[tauri::command]
pub fn terminal_open(state: State<'_, AppState>, id: i64) -> AppResult<()> {
    let root = state.repo_path(id)?;
    editors::open_terminal(&root, &state.settings().claude_code.terminal)
}

/// Resolves a conflicted file in the external merge tool from Settings (or Git's merge.tool).
#[tauri::command]
pub async fn conflict_mergetool(
    state: State<'_, AppState>,
    id: i64,
    path: String,
) -> AppResult<()> {
    let tool = state.settings().tools.merge_tool;
    let lock = state.repo_lock(id);
    let _g = lock.lock().await;
    repo!(state, id, git, root, r);
    r.conflict_mergetool(&path, &tool).await
}
