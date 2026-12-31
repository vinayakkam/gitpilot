//! GitPilot inside another Tauri app, as Dewim shows it in a tab.
//!
//! The backend is a plugin named "gitpilot" there, with every command of the program. The UI is
//! the same page, built with `npm run build:embed`, in a frame of that app's window: it calls
//! `plugin:gitpilot|<command>` (src/lib/ipc.ts). The app allows those commands when it is built,
//! reading their names from handler.rs.
//!
//! GitPilot keeps its own data there, the repositories, settings and sign-ins the program uses,
//! so both see the same. Remote control stays with the program: a second copy answering the same
//! phone would only get in its way.

use tauri::plugin::{Builder, TauriPlugin};
use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent, Wry};

use crate::state::AppState;

/// The program's identifier, which names its data and config folders.
pub const IDENTIFIER: &str = "in.co.olittechnologies.gitpilot";

/// Present while GitPilot runs inside another app.
struct Embedded;

/// Whether GitPilot runs inside another app, where the app's name and version aren't GitPilot's.
pub fn is_embedded(app: &AppHandle) -> bool {
    app.try_state::<Embedded>().is_some()
}

/// GitPilot's version, also inside another app.
pub fn version(app: &AppHandle) -> String {
    if is_embedded(app) {
        env!("CARGO_PKG_VERSION").to_string()
    } else {
        app.package_info().version.to_string()
    }
}

/// GitPilot as a plugin for another app. Register it with `.plugin(gitpilot_lib::embed::plugin())`,
/// along with the dialog, clipboard-manager, opener and notification plugins the UI uses.
pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new("gitpilot")
        .invoke_handler(handler!())
        .setup(|app, _api| {
            let paths = app.path();
            let st = AppState::new(paths.data_dir()?.join(IDENTIFIER), paths.config_dir()?.join(IDENTIFIER))
                .map_err(|e| Box::new(e) as Box<dyn std::error::Error>)?;
            let handle = app.clone();
            st.set_notifier(move |event, payload| {
                let _ = handle.emit(event, payload);
            });
            app.manage(st);
            app.manage(Embedded);
            Ok(())
        })
        .on_event(|app, event| {
            if let RunEvent::WindowEvent { label, event: WindowEvent::Destroyed, .. } = event {
                if let Some(st) = app.try_state::<AppState>() {
                    st.release_window(label);
                }
            }
        })
        .build()
}
