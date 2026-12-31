//! GitPilot backend.

#[macro_use]
mod handler;

pub mod agents;
pub mod ai;
pub mod claude_code;
pub mod claude_sessions;
pub mod cli;
mod commands;
pub mod db;
pub mod diagnostics;
pub mod editors;
pub mod embed;
pub mod error;
pub mod extend;
pub mod git;
pub mod github;
pub mod github_pr;
pub mod mcp;
pub mod native;
pub mod opencode;
pub mod remote;
pub mod secrets;
pub mod settings;
pub mod signing_keys;
pub mod state;
pub mod token_burner;
pub mod updates;
pub mod watch;

#[cfg(feature = "app")]
use tauri::Manager;

#[cfg(feature = "app")]
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            let config = app.path().app_config_dir()?;
            let st = state::AppState::new(data, config)
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;
            // So the parts of the backend that act on their own -- the remote-control loop asking
            // whether a phone may push -- can reach the windows without an `AppHandle` of their own.
            let handle = app.handle().clone();
            st.set_notifier(move |event, payload| {
                use tauri::Emitter;
                let _ = handle.emit(event, payload);
            });
            app.manage(st);
            // Only if the user already turned remote control on; it stops itself when turned off.
            commands::remote::start_if_enabled(&app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                if let Some(st) = window.try_state::<state::AppState>() {
                    st.release_window(window.label());
                }
            }
        })
        .invoke_handler(handler!())
        .run(tauri::generate_context!())
        .expect("error while running GitPilot");
}
