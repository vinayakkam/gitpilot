//! Reaching GitPilot from outside it: the `gitpilot` command, and the MCP server.
//!
//! One command, and it only reads. The install half arrives in 0.8.5 (see `extend.rs` for why
//! the detection is the part worth building first).

use crate::error::AppResult;
use crate::extend;

/// Where the `gitpilot` command and the MCP registrations stand on this machine, and what
/// installing them would do. Changes nothing.
#[tauri::command]
pub async fn extend_status() -> AppResult<extend::ExtendStatus> {
    extend::status()
}
