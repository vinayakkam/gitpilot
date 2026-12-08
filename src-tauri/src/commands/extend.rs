//! Setting up the coding tools and their MCP servers.
//!
//! Both commands only read: one reports the machine, the other says what setting a server up
//! would do. The doing lands in 0.8.5 (see `extend.rs` for why that half comes second).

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
