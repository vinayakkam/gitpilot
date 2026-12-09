// Prevents an extra console window on Windows in release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // `gitpilot mcp`: a coding agent asking GitPilot questions over stdio. No window, no Tauri.
    if std::env::args_os().nth(1).is_some_and(|a| a == "mcp") {
        std::process::exit(gitpilot_lib::mcp::main());
    }
    gitpilot_lib::run()
}
