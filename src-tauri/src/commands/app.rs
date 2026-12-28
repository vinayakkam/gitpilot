use serde::Serialize;
use tauri::{AppHandle, State};
use ts_rs::TS;

use crate::error::{AppError, AppResult};
use crate::git::repo::{self, Identity};
use crate::secrets::{self, KeyStatus};
use crate::settings::{AiProviderKind, Settings};
use crate::state::AppState;

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AppInfo {
    pub version: String,
    pub os: String,
    pub git_path: Option<String>,
    pub git_version: Option<String>,
    pub git_error: Option<AppError>,
    pub global_identity: Option<Identity>,
    pub data_dir: String,
}

#[tauri::command]
pub async fn app_info(app: AppHandle, state: State<'_, AppState>) -> AppResult<AppInfo> {
    let (git_path, git_version, git_error, global_identity) = match state.git() {
        Ok(g) => match repo::git_version(&g).await {
            Ok(v) => {
                let id = repo::global_identity(&g).await.ok();
                (Some(g.exe().display().to_string()), Some(v), None, id)
            }
            Err(e) => (Some(g.exe().display().to_string()), None, Some(e), None),
        },
        Err(e) => (None, None, Some(e), None),
    };
    Ok(AppInfo {
        // Same source the updater compares against (tauri.conf.json "version").
        version: app.package_info().version.to_string(),
        os: std::env::consts::OS.to_string(),
        git_path,
        git_version,
        git_error,
        global_identity,
        data_dir: state.data_dir.display().to_string(),
    })
}

#[tauri::command]
pub fn settings_get(state: State<'_, AppState>) -> Settings {
    state.settings()
}

/// Saves settings and tells every window ("settings-changed"), so they all use them at once.
#[tauri::command]
pub fn settings_save(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: Settings,
) -> AppResult<Settings> {
    use tauri::Emitter;
    // last_repo_id and remote control's state are owned by the backend.
    let mut s = settings;
    s.keep_backend_owned(&state.settings());
    let saved = state.save_settings(s)?;
    let _ = app.emit("settings-changed", &saved);
    Ok(saved)
}

#[tauri::command]
pub fn secret_status(provider: AiProviderKind) -> KeyStatus {
    secrets::status(provider)
}

#[tauri::command]
pub fn secret_set(provider: AiProviderKind, key: String) -> AppResult<KeyStatus> {
    secrets::set(provider, &key)?;
    Ok(secrets::status(provider))
}

#[tauri::command]
pub fn secret_clear(provider: AiProviderKind) -> AppResult<KeyStatus> {
    secrets::clear(provider)?;
    Ok(secrets::status(provider))
}

#[tauri::command]
pub fn update_support() -> crate::updates::UpdateSupport {
    crate::updates::support()
}

/// Every published version, newest first, so someone can go back to one that worked for them.
#[tauri::command]
pub async fn update_versions(app: tauri::AppHandle) -> AppResult<Vec<crate::updates::PastRelease>> {
    let running = app.package_info().version.to_string();
    crate::updates::past_releases(&running).await
}
/// The newest published version, or nothing when this is already it.
///
/// The updater plugin only ever sees the newest full release, which is what most people want.
/// Somebody who has turned pre-releases on wants the other answer, and this is where it comes
/// from: the same public list the Earlier versions pane reads, filtered by that switch.
#[tauri::command]
pub async fn update_newest(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
) -> AppResult<Option<crate::updates::PastRelease>> {
    let running = app.package_info().version.to_string();
    let wants_pre = state.settings().prerelease_updates;
    let all = crate::updates::past_releases(&running).await?;
    Ok(crate::updates::newest_of(&all, &running, wants_pre))
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UpdateProgress {
    #[ts(type = "number")]
    pub done: u64,
    #[ts(type = "number | null")]
    pub total: Option<u64>,
}

/// Installs the newest release through pacman (Arch packages only; see `updates::support`).
#[tauri::command]
pub async fn update_install_pacman(
    app: AppHandle,
    on_progress: tauri::ipc::Channel<UpdateProgress>,
) -> AppResult<String> {
    if crate::updates::support().install_kind != "pacman" {
        return Err(AppError::invalid(
            "This copy of GitPilot wasn't installed with pacman.",
        ));
    }
    crate::updates::install_pacman(&app, |done, total| {
        let _ = on_progress.send(UpdateProgress { done, total });
    })
    .await
}

/// Writes the portable settings (see `diagnostics`) to the Downloads folder, or the home folder
/// when there's none, and returns where. The backend chooses the path, so no save dialog is needed.
#[tauri::command]
pub fn settings_export(app: AppHandle, state: State<'_, AppState>) -> AppResult<String> {
    let text = crate::diagnostics::export_text(
        &state.settings(),
        &app.package_info().version.to_string(),
    )?;
    let dir = dirs::download_dir()
        .filter(|d| d.is_dir())
        .or_else(dirs::home_dir)
        .ok_or_else(|| AppError::invalid("There's no Downloads or home folder to save to."))?;
    let path = crate::diagnostics::export_path(&dir, &crate::diagnostics::today());
    std::fs::write(&path, text)?;
    Ok(path.display().to_string())
}

/// Replaces the preferences with the ones in `path` (a file the user picked), keeping this
/// computer's paired devices, program paths and last repository. Nothing changes on any error.
#[tauri::command]
pub fn settings_import(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> AppResult<Settings> {
    use tauri::Emitter;
    let p = std::path::Path::new(&path);
    let meta =
        std::fs::metadata(p).map_err(|_| AppError::invalid("That file couldn't be opened."))?;
    if !meta.is_file() || meta.len() > crate::diagnostics::MAX_IMPORT_BYTES {
        return Err(AppError::invalid("This isn't a GitPilot settings file."));
    }
    let text = std::fs::read_to_string(p)
        .map_err(|_| AppError::invalid("This isn't a GitPilot settings file."))?;
    let s = crate::diagnostics::import_text(&text, &state.settings())?;
    let saved = state.save_settings(s)?;
    let _ = app.emit("settings-changed", &saved);
    Ok(saved)
}

/// A plain-text report for a bug report, with credentials and the home folder removed.
/// `errors` are the errors this window showed recently (the frontend keeps them).
#[tauri::command]
pub async fn diagnostics_report(
    app: AppHandle,
    state: State<'_, AppState>,
    errors: Vec<crate::diagnostics::RecentError>,
) -> AppResult<String> {
    let (git_version, git_error) = match state.git() {
        Ok(g) => match repo::git_version(&g).await {
            Ok(v) => (Some(v), None),
            Err(e) => (None, Some(e.message)),
        },
        Err(e) => (None, Some(e.message)),
    };
    let desktop = if cfg!(target_os = "linux") {
        let de = std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default();
        let session = std::env::var("XDG_SESSION_TYPE").unwrap_or_default();
        match (de.is_empty(), session.is_empty()) {
            (true, true) => None,
            (false, true) => Some(de),
            (true, false) => Some(session),
            (false, false) => Some(format!("{de} ({session})")),
        }
    } else {
        None
    };
    let facts = crate::diagnostics::Facts {
        version: app.package_info().version.to_string(),
        install_kind: crate::updates::support().install_kind,
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        os_version: sysinfo::System::long_os_version(),
        desktop,
        git_version,
        git_error,
        repos: state.db(crate::db::list).map(|r| r.len()).unwrap_or(0),
        home: dirs::home_dir().map(|h| h.display().to_string()),
    };
    Ok(crate::diagnostics::report(
        &facts,
        &state.settings(),
        &errors,
    ))
}
