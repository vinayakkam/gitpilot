//! Remote control, from the Settings screen.
//!
//! Thin on purpose: everything real happens in `remote::service`. Note what is *not* here --
//! there is no command that takes a pairing key or runs a phone command locally, so nothing in
//! the UI can hand a key to anything, and a page in a WebView cannot impersonate a phone.

use tauri::{AppHandle, Emitter, Manager, State};

use crate::error::AppResult;
use crate::remote::service::{self, Pairing, RemoteStatus};
use crate::state::AppState;

#[tauri::command]
pub async fn remote_status(state: State<'_, AppState>) -> AppResult<RemoteStatus> {
    Ok(service::status(&state).await)
}

/// Turns the feature on or off. Turning it off stops the loop but keeps paired phones, so it can
/// be turned on again without pairing anything twice.
#[tauri::command]
pub async fn remote_enable(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> AppResult<RemoteStatus> {
    state.update_settings(|s| s.remote.enabled = enabled)?;
    if enabled {
        service::spawn_loop(&app);
    }
    Ok(service::status(&state).await)
}

/// Starts pairing: opens a relay channel, makes a key, and returns what the QR code should show.
#[tauri::command]
pub async fn remote_pair_start(
    app: AppHandle,
    state: State<'_, AppState>,
    name: String,
    allow: crate::settings::RemoteAllow,
) -> AppResult<Pairing> {
    let pairing = service::pair_start(&state, &name, allow).await?;
    service::spawn_loop(&app);
    Ok(pairing)
}

#[tauri::command]
pub async fn remote_device_remove(
    state: State<'_, AppState>,
    device: String,
) -> AppResult<RemoteStatus> {
    service::remove_device(&state, &device).await?;
    Ok(service::status(&state).await)
}

/// Checks for commands straight away, instead of waiting for the next pass. Used by the "test the
/// connection" button in Settings, where waiting fifteen seconds would feel broken.
#[tauri::command]
pub async fn remote_poll_now(app: AppHandle, state: State<'_, AppState>) -> AppResult<usize> {
    let pass = service::poll_once(&state).await;
    if pass.handled > 0 {
        let _ = app.emit("remote-activity", pass.handled);
    }
    Ok(pass.handled)
}

/// Starts the listening loop at startup when the user already had it on.
pub fn start_if_enabled(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        if state.settings().remote.enabled {
            service::spawn_loop(app);
        }
    }
}

/// Everything a device has asked this computer to do, newest first. Shown in Settings so the user
/// can see what happened while they weren't there.
#[tauri::command]
pub async fn remote_activity(
    state: State<'_, AppState>,
    limit: u32,
) -> AppResult<Vec<crate::db::RemoteActivity>> {
    state.db(|c| crate::db::remote_activity_list(c, limit))
}

#[tauri::command]
pub async fn remote_activity_clear(state: State<'_, AppState>) -> AppResult<()> {
    state.db(crate::db::remote_activity_clear)
}

/// Commands still waiting for a yes or no, for a window that has just been opened.
#[tauri::command]
pub async fn remote_approvals(
    state: State<'_, AppState>,
) -> AppResult<Vec<crate::remote::approval::PendingApproval>> {
    Ok(state.approvals_pending())
}

/// Answers one waiting command. False when it is no longer waiting: it timed out, or another
/// window answered it first.
#[tauri::command]
pub async fn remote_approval_answer(
    state: State<'_, AppState>,
    id: String,
    decision: crate::remote::approval::Decision,
) -> AppResult<bool> {
    Ok(state.approval_answer(&id, decision))
}

/// Turns one kind of command on or off for one device, from the Settings list.
#[tauri::command]
pub async fn remote_device_allow(
    state: State<'_, AppState>,
    device: String,
    need: crate::remote::approval::Need,
    allowed: bool,
) -> AppResult<RemoteStatus> {
    state.update_settings(|s| {
        if let Some(d) = s.remote.devices.iter_mut().find(|d| d.id == device) {
            if allowed {
                need.grant(&mut d.allow);
            } else {
                match need {
                    crate::remote::approval::Need::Nothing => {}
                    crate::remote::approval::Need::Commit => d.allow.commit = false,
                    crate::remote::approval::Need::Pull => d.allow.pull = false,
                    crate::remote::approval::Need::Push => d.allow.push = false,
                }
            }
        }
    })?;
    Ok(service::status(&state).await)
}

// --- Driving another computer (0.8.0) --------------------------------------------------------
//
// The mirror image of everything above: there, a device drives this computer; here, this computer
// drives another. Same protocol, same commands, same confirmations on the far machine.

/// The computers this one can drive.
#[tauri::command]
pub async fn remote_control_list(
    state: State<'_, AppState>,
) -> AppResult<Vec<crate::settings::RemoteComputer>> {
    Ok(state.settings().remote.computers)
}

/// Adds one from a pairing code, and says hello to make sure it works.
#[tauri::command]
pub async fn remote_control_add(
    state: State<'_, AppState>,
    code: String,
    name: String,
) -> AppResult<crate::settings::RemoteComputer> {
    crate::remote::control::add(&state, &code, &name).await
}

#[tauri::command]
pub async fn remote_control_remove(state: State<'_, AppState>, device: String) -> AppResult<()> {
    crate::remote::control::remove(&state, &device).await
}

/// Runs one of the allowed commands on that computer and hands back its answer verbatim.
///
/// The command is the same `Command` a phone sends, so this cannot ask for anything a phone
/// cannot: the far computer is the only thing that decides what is allowed.
#[tauri::command]
pub async fn remote_control_run(
    state: State<'_, AppState>,
    device: String,
    command: crate::remote::dispatch::Command,
) -> AppResult<crate::remote::dispatch::Reply> {
    crate::remote::control::run(&state, &device, &command).await
}
