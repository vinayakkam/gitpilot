//! Setting up the coding tools and their MCP servers.
//!
//! Reading is free; doing anything is behind a button that says what it will do. Each of these
//! hands back every step it took, in order, so a half-finished install says which half.

use tauri::State;

use crate::error::AppResult;
use crate::extend;
use crate::state::AppState;

/// Both coding tools, their MCP servers, and what GitPilot would do about either.
#[tauri::command]
pub async fn extend_status(state: State<'_, AppState>) -> AppResult<extend::ExtendStatus> {
    let s = state.settings();
    extend::status(&s.claude_code.path, &s.opencode.path).await
}

/// What setting one server up would do, step by step, before any of it is done.
#[tauri::command]
pub async fn extend_plan(
    tool: extend::CodingTool,
    server: extend::NewMcpServer,
) -> AppResult<Vec<extend::PlanStep>> {
    extend::plan_for_server(tool, &server)
}

/// Installs one coding tool: straight from its maker on Linux, with npm elsewhere (bringing
/// Node.js with winget on Windows if npm isn't there), or with npm when asked for.
#[tauri::command]
pub async fn extend_install(
    tool: extend::CodingTool,
    method: Option<extend::InstallMethod>,
    on_phase: tauri::ipc::Channel<String>,
) -> AppResult<Vec<extend::InstallReport>> {
    let method = method.unwrap_or_else(extend::default_method);
    extend::install(tool, method, |p| {
        let _ = on_phase.send(p);
    })
    .await
}

/// Opens a tool's own configuration file in the user's default app, for the edits GitPilot
/// won't make itself (OpenCode has no command for removing a server).
#[tauri::command]
pub async fn extend_open_config(app: tauri::AppHandle, tool: extend::CodingTool) -> AppResult<()> {
    use tauri_plugin_opener::OpenerExt;
    let path = extend::config_file(tool)?;
    app.opener()
        .open_path(path.display().to_string(), None::<&str>)
        .map_err(|e| {
            crate::error::AppError::new(
                crate::error::ErrorKind::PathNotFound,
                "GitPilot couldn't open the file. Its path is shown above; open it in your editor.",
            )
            .with_detail(e.to_string())
        })
}

/// Tells one tool about one MCP server, through that tool's own command.
#[tauri::command]
pub async fn extend_mcp_add(
    state: State<'_, AppState>,
    tool: extend::CodingTool,
    server: extend::NewMcpServer,
) -> AppResult<extend::InstallReport> {
    let configured = configured_path(&state, tool);
    extend::mcp_add(tool, &server, &configured).await
}

/// Takes one MCP server back out of one tool.
#[tauri::command]
pub async fn extend_mcp_remove(
    state: State<'_, AppState>,
    tool: extend::CodingTool,
    name: String,
) -> AppResult<extend::InstallReport> {
    let configured = configured_path(&state, tool);
    extend::mcp_remove(tool, &name, &configured).await
}

/// Registers GitPilot itself with one tool, as the MCP server it offers.
#[tauri::command]
pub async fn extend_register_self(
    state: State<'_, AppState>,
    tool: extend::CodingTool,
) -> AppResult<extend::InstallReport> {
    let configured = configured_path(&state, tool);
    extend::register_self(tool, &configured).await
}

/// Starts `gitpilot mcp` the way a coding tool would and asks it to list the repositories.
#[tauri::command]
pub async fn extend_check_self() -> AppResult<extend::InstallReport> {
    extend::check_self().await
}

/// The path the user set for that tool in Settings, if any: it wins over PATH, as everywhere else.
fn configured_path(state: &State<'_, AppState>, tool: extend::CodingTool) -> String {
    let s = state.settings();
    match tool {
        extend::CodingTool::ClaudeCode => s.claude_code.path.clone(),
        extend::CodingTool::OpenCode => s.opencode.path.clone(),
    }
}
