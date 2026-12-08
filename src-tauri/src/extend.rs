//! Setting up the coding tools, the MCP servers they talk to, and GitPilot as one of them.
//!
//! **This is the framework, not the feature.** Everything here reads: which tools are on this
//! machine, where each keeps its MCP servers, what is registered already, and -- step by step
//! -- what GitPilot *would* run to change any of it. Nothing is installed, no configuration is
//! written, no process is started beyond asking an installed tool its version. The doing lands
//! in 0.8.5, on exactly these shapes, and every step it performs is a `PlanStep` that was on
//! the screen first.
//!
//! Why this half first. The risk in a feature like this is not the writing, it is the guessing:
//! the wrong package name installs something nobody asked for, and an MCP entry written into
//! the wrong file -- or on top of somebody's own -- is worse than no entry at all. So the
//! detection is the part worth having early, worth testing on its own, and worth showing the
//! user before anything happens to their machine.
//!
//! Three things, all going through the same shapes:
//!
//! - **The coding tools** (Claude Code, OpenCode): installed globally with npm, with a fixed
//!   argument vector. The documented one-liners pipe a downloaded script into a shell and
//!   GitPilot will not do that on anyone's behalf; where npm is missing it points at the
//!   official instructions rather than inventing a way round.
//! - **The MCP servers the user asks for**: registered through each tool's *own* command
//!   (`claude mcp add-json`, `opencode mcp add`), never by GitPilot rewriting that tool's
//!   configuration file. Those files hold the user's own work. Reading them to list what is
//!   there is safe, and that is all this does with them.
//! - **GitPilot itself as an MCP server**, so an agent can ask it what changed, what a commit
//!   did, or who is credited with a file, over the same code paths the app uses instead of
//!   shelling out to git and parsing the output. The tools it would offer are read-only on
//!   purpose (`MCP_TOOLS`): an agent that can ask questions is useful, and one that can commit
//!   on its own behalf is a different decision, to be taken on its own and not smuggled in
//!   with this one.

use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::process::Command;
use ts_rs::TS;

use crate::cli;
use crate::error::{AppError, AppResult, ErrorKind};

/// The release that does all this. Shown, so nobody mistakes the plan for the feature.
pub const ARRIVES_IN: &str = "0.8.5";

/// The name GitPilot would register itself under, in every host.
pub const MCP_SERVER_NAME: &str = "gitpilot";

/// A coding tool GitPilot can set up and hand work to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum CodingTool {
    ClaudeCode,
    OpenCode,
}

impl CodingTool {
    pub fn label(self) -> &'static str {
        match self {
            CodingTool::ClaudeCode => "Claude Code",
            CodingTool::OpenCode => "OpenCode",
        }
    }

    /// What the executable is called on PATH.
    pub fn bin(self) -> &'static str {
        match self {
            CodingTool::ClaudeCode => "claude",
            CodingTool::OpenCode => "opencode",
        }
    }

    /// The npm package that installs it, globally.
    pub fn package(self) -> &'static str {
        match self {
            CodingTool::ClaudeCode => "@anthropic-ai/claude-code@latest",
            CodingTool::OpenCode => "@opencode/cli",
        }
    }

    /// Where the official instructions live, for the cases GitPilot won't handle itself.
    pub fn docs(self) -> &'static str {
        match self {
            CodingTool::ClaudeCode => "https://code.claude.com/docs/en/setup",
            CodingTool::OpenCode => "https://opencode.ai/docs",
        }
    }

    /// The file the tool keeps its own MCP servers in, relative to the home directory.
    ///
    /// Relative, and resolved against `home()` by the caller, so a test does not depend on
    /// whose machine it runs on.
    pub fn config_rel(self) -> &'static [&'static str] {
        match self {
            // User-scope servers live under the top-level `mcpServers` key.
            CodingTool::ClaudeCode => &[".claude.json"],
            CodingTool::OpenCode => &[".config", "opencode", "opencode.json"],
        }
    }

    fn config_path(self) -> Option<PathBuf> {
        let mut p = cli::home()?;
        for part in self.config_rel() {
            p = p.join(part);
        }
        Some(p)
    }

    /// What 0.8.5 will run to tell this tool about a server. Shown before it is ever run.
    pub fn add_command(self, name: &str, command: &str, args: &[String]) -> String {
        let rest = if args.is_empty() {
            String::new()
        } else {
            format!(" {}", args.join(" "))
        };
        match self {
            CodingTool::ClaudeCode => format!(
                "claude mcp add-json {name} '{{\"type\":\"stdio\",\"command\":\"{command}\",\"args\":[…]}}' --scope user"
            ),
            CodingTool::OpenCode => format!("opencode mcp add {name} --global -- {command}{rest}"),
        }
    }
}

/// One thing setting up would do. 0.8.5 performs these; today they are shown, not run.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlanStep {
    /// What it does, in a sentence a person can check.
    pub what: String,
    /// The command it runs, or the file it touches.
    pub where_: String,
    /// It would change something that already exists, rather than add something new.
    pub edits_existing: bool,
}

fn step(what: impl Into<String>, where_: impl Into<String>, edits_existing: bool) -> PlanStep {
    PlanStep {
        what: what.into(),
        where_: where_.into(),
        edits_existing,
    }
}

/// One MCP server a tool is already set up to talk to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct McpServer {
    pub name: String,
    /// The command line, joined for display: `npx -y @modelcontextprotocol/server-filesystem .`
    pub command: String,
    /// `stdio`, `local`, `http`: a server GitPilot cannot describe still gets listed, by name.
    pub kind: String,
    /// This one is GitPilot.
    pub is_gitpilot: bool,
}

/// What one tool looks like on this machine right now, and what would be done to it.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ToolStatus {
    pub tool: CodingTool,
    pub label: String,
    pub installed: bool,
    /// Where it was found, when it was.
    pub path: Option<String>,
    /// Its own `--version`, when it answers.
    pub version: Option<String>,
    /// What GitPilot would run to install it.
    pub install_with: String,
    pub docs: String,
    /// Where its MCP servers are configured, if that can be worked out.
    pub config: Option<String>,
    /// Whether that file is there already, so a change would edit rather than create.
    pub config_exists: bool,
    pub servers: Vec<McpServer>,
    /// GitPilot is already registered with this tool.
    pub has_gitpilot: bool,
    /// What installing it, and registering GitPilot with it, would do.
    pub plan: Vec<PlanStep>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExtendStatus {
    /// npm, which is how GitPilot would install either tool. Without it, only docs can help.
    pub npm: Option<String>,
    pub tools: Vec<ToolStatus>,
    /// The tools GitPilot would offer an agent over MCP, named and described.
    pub mcp_tools: Vec<PlanStep>,
    /// The name GitPilot registers itself under.
    pub server_name: String,
    /// The release that turns all of this from a plan into a feature.
    pub arrives_in: String,
}

/// A server the user is asking for, as typed. Checked here; registered in 0.8.5.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewMcpServer {
    pub name: String,
    /// The executable: `npx`, `uvx`, a path.
    pub command: String,
    /// Its arguments, already split: never a string to be handed to a shell.
    pub args: Vec<String>,
}

/// The read-only tools GitPilot would offer an agent.
pub const MCP_TOOLS: &[(&str, &str)] = &[
    (
        "list_repositories",
        "The repositories GitPilot knows about, with each one's branch.",
    ),
    (
        "working_changes",
        "What is changed, staged and conflicted in one repository right now.",
    ),
    ("file_diff", "The diff of one file, staged or unstaged."),
    ("recent_commits", "The last commits on a branch."),
    (
        "file_timeline",
        "Every commit that touched one file, with the name it had then.",
    ),
    (
        "file_credits",
        "Who the commits behind a file's lines credit: people, and agents.",
    ),
];

fn bad(msg: &str) -> AppError {
    AppError::new(ErrorKind::InvalidInput, msg)
}

/// Names go into other tools' configuration files, so they are kept boring on purpose.
pub fn check_name(name: &str) -> AppResult<()> {
    let n = name.trim();
    if n.is_empty() {
        return Err(bad("Give the server a name."));
    }
    if n.len() > 64 {
        return Err(bad("That name is too long; 64 characters at most."));
    }
    if !n
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(bad(
            "A server name can hold letters, numbers, dashes and underscores.",
        ));
    }
    Ok(())
}

/// The command and its arguments, checked before they are ever shown as a plan -- and, in
/// 0.8.5, before they are run.
pub fn check_command(command: &str, args: &[String]) -> AppResult<()> {
    let c = command.trim();
    if c.is_empty() {
        return Err(bad("Give the command that starts the server."));
    }
    if args.len() > 32 {
        return Err(bad("That is more arguments than a server should need."));
    }
    for part in std::iter::once(&c.to_string()).chain(args.iter()) {
        if part.contains('\0') || part.contains('\n') {
            return Err(bad("A command can't contain line breaks."));
        }
    }
    Ok(())
}

/// What 0.8.5 would do to give one tool a server the user asked for. Nothing is run.
pub fn plan_for_server(tool: CodingTool, server: &NewMcpServer) -> AppResult<Vec<PlanStep>> {
    check_name(&server.name)?;
    check_command(&server.command, &server.args)?;
    let name = server.name.trim();
    let config = tool
        .config_path()
        .map(|p| p.display().to_string())
        .unwrap_or_else(|| "the tool's own configuration".to_string());
    Ok(vec![
        step(
            format!("Tell {} about “{name}”, with its own command", tool.label()),
            tool.add_command(name, server.command.trim(), &server.args),
            false,
        ),
        step(
            format!("{} writes the server into its configuration", tool.label()),
            config,
            true,
        ),
    ])
}

/// Which MCP servers a tool already has, read from its own configuration file.
///
/// Read-only, and forgiving: a file that isn't there, isn't JSON, or is laid out in a way this
/// doesn't recognise means "nothing to show", never an error. The list is a convenience; the
/// tool's own command is the authority.
pub fn servers_in(json: &serde_json::Value, tool: CodingTool) -> Vec<McpServer> {
    let map = match tool {
        CodingTool::ClaudeCode => json.get("mcpServers"),
        CodingTool::OpenCode => json.get("mcp").and_then(|m| m.get("servers")),
    };
    let Some(obj) = map.and_then(|m| m.as_object()) else {
        return Vec::new();
    };
    let mut out: Vec<McpServer> = obj
        .iter()
        .map(|(name, body)| {
            // Both shapes turn up: a command plus args, or one array holding both.
            let command = match body.get("command") {
                Some(serde_json::Value::String(s)) => {
                    let args = body
                        .get("args")
                        .and_then(|a| a.as_array())
                        .map(|a| {
                            a.iter()
                                .filter_map(|v| v.as_str())
                                .collect::<Vec<_>>()
                                .join(" ")
                        })
                        .unwrap_or_default();
                    format!("{s} {args}").trim().to_string()
                }
                Some(serde_json::Value::Array(a)) => a
                    .iter()
                    .filter_map(|v| v.as_str())
                    .collect::<Vec<_>>()
                    .join(" "),
                _ => body
                    .get("url")
                    .and_then(|u| u.as_str())
                    .unwrap_or_default()
                    .to_string(),
            };
            let kind = body
                .get("type")
                .and_then(|t| t.as_str())
                .unwrap_or(if command.starts_with("http") {
                    "remote"
                } else {
                    "local"
                })
                .to_string();
            McpServer {
                is_gitpilot: name == MCP_SERVER_NAME,
                name: name.clone(),
                command,
                kind,
            }
        })
        .collect();
    out.sort_by(|a, b| a.name.cmp(&b.name));
    out
}

fn servers_of(tool: CodingTool) -> Vec<McpServer> {
    let Some(path) = tool.config_path() else {
        return Vec::new();
    };
    let Ok(text) = std::fs::read_to_string(&path) else {
        return Vec::new();
    };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&text) else {
        return Vec::new();
    };
    servers_in(&json, tool)
}

/// Asks an installed tool its version. The only process this module ever starts, and it only
/// asks a question.
async fn version_of(path: &str) -> Option<String> {
    let mut cmd = Command::new(path);
    cmd.arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let out = tokio::time::timeout(Duration::from_secs(10), cmd.output())
        .await
        .ok()?
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let line = text.lines().next().unwrap_or_default().trim().to_string();
    (!line.is_empty()).then_some(line)
}

fn npm_bin() -> &'static str {
    if cfg!(windows) {
        "npm.cmd"
    } else {
        "npm"
    }
}

async fn tool_status(tool: CodingTool, configured: &str, npm: Option<&str>) -> ToolStatus {
    let found = cli::locate(configured, tool.bin(), Vec::new());
    let path = found.as_ref().map(|(p, _)| p.display().to_string());
    let version = match &path {
        Some(p) => version_of(p).await,
        None => None,
    };
    let installed = path.is_some();
    let servers = servers_of(tool);
    let has_gitpilot = servers.iter().any(|s| s.is_gitpilot);
    let config = tool.config_path();
    let config_exists = config.as_ref().map(|p| p.exists()).unwrap_or(false);

    let mut plan = Vec::new();
    if !installed {
        plan.push(match npm {
            Some(n) => step(
                format!("Install {} for your user, with npm", tool.label()),
                format!("{n} install -g {}", tool.package()),
                false,
            ),
            None => step(
                format!(
                    "Install npm first: it is how GitPilot installs {}",
                    tool.label()
                ),
                tool.docs(),
                false,
            ),
        });
    }
    if !has_gitpilot {
        plan.push(step(
            format!("Offer GitPilot to {} as an MCP server", tool.label()),
            tool.add_command(MCP_SERVER_NAME, "gitpilot", &["mcp".to_string()]),
            false,
        ));
        plan.push(step(
            format!("{} writes that server into its configuration", tool.label()),
            config
                .as_ref()
                .map(|p| p.display().to_string())
                .unwrap_or_else(|| "its own configuration".into()),
            config_exists,
        ));
    }

    ToolStatus {
        tool,
        label: tool.label().to_string(),
        installed,
        path,
        version,
        install_with: format!("npm install -g {}", tool.package()),
        docs: tool.docs().to_string(),
        config: config.map(|p| p.display().to_string()),
        config_exists,
        servers,
        has_gitpilot,
        plan,
    }
}

/// Both tools, their versions, the MCP servers each already knows about, and what 0.8.5 would
/// do about any of it. Reads only.
pub async fn status(claude_path: &str, opencode_path: &str) -> AppResult<ExtendStatus> {
    let npm = which::which(npm_bin())
        .ok()
        .map(|p| p.display().to_string());
    Ok(ExtendStatus {
        tools: vec![
            tool_status(CodingTool::ClaudeCode, claude_path, npm.as_deref()).await,
            tool_status(CodingTool::OpenCode, opencode_path, npm.as_deref()).await,
        ],
        npm,
        mcp_tools: MCP_TOOLS
            .iter()
            .map(|(name, what)| step(*what, format!("{MCP_SERVER_NAME}.{name}"), false))
            .collect(),
        server_name: MCP_SERVER_NAME.to_string(),
        arrives_in: ARRIVES_IN.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_server_name_is_boring_on_purpose() {
        assert!(check_name("context7").is_ok());
        assert!(check_name("my-server_2").is_ok());
        assert!(check_name("").is_err());
        assert!(check_name("has space").is_err());
        assert!(check_name("semi;colon").is_err());
        assert!(check_name(&"x".repeat(65)).is_err());
    }

    #[test]
    fn a_command_is_checked_before_it_is_ever_shown() {
        assert!(check_command("npx", &["-y".into(), "pkg".into()]).is_ok());
        assert!(check_command("  ", &[]).is_err());
        assert!(check_command("npx", &["one\ntwo".into()]).is_err());
        assert!(check_command("npx", &vec!["a".to_string(); 33]).is_err());
    }

    #[test]
    fn each_tool_knows_how_it_is_installed_and_where_its_config_lives() {
        for tool in [CodingTool::ClaudeCode, CodingTool::OpenCode] {
            assert!(!tool.package().is_empty());
            assert!(tool.docs().starts_with("https://"));
            assert!(!tool.config_rel().is_empty());
            // Relative, so the path is the user's own home and not a guess at a drive.
            assert!(!tool.config_rel()[0].starts_with('/'));
            assert!(!tool.config_rel()[0].contains(':'));
        }
    }

    #[test]
    fn the_plan_for_a_server_names_the_tools_own_command() {
        let server = NewMcpServer {
            name: "files".into(),
            command: "npx".into(),
            args: vec![
                "-y".into(),
                "@modelcontextprotocol/server-filesystem".into(),
            ],
        };
        let claude = plan_for_server(CodingTool::ClaudeCode, &server).unwrap();
        assert!(claude[0].where_.starts_with("claude mcp add-json files"));
        assert!(claude[1].edits_existing);
        let opencode = plan_for_server(CodingTool::OpenCode, &server).unwrap();
        assert!(opencode[0]
            .where_
            .contains("opencode mcp add files --global -- npx -y"));
    }

    #[test]
    fn a_server_the_user_got_wrong_is_refused_before_it_reaches_a_plan() {
        let bad = NewMcpServer {
            name: "two words".into(),
            command: "npx".into(),
            args: vec![],
        };
        assert!(plan_for_server(CodingTool::ClaudeCode, &bad).is_err());
    }

    #[test]
    fn claude_code_servers_are_read_from_the_user_scope_only() {
        let json: serde_json::Value = serde_json::from_str(
            r#"{"mcpServers":{"files":{"type":"stdio","command":"npx","args":["-y","fs","."]},
                 "gitpilot":{"command":"gitpilot","args":["mcp"]}},
                "projects":{"/somewhere":{"mcpServers":{"other":{"command":"nope"}}}}}"#,
        )
        .unwrap();
        let found = servers_in(&json, CodingTool::ClaudeCode);
        assert_eq!(
            found.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(),
            vec!["files", "gitpilot"]
        );
        assert_eq!(found[0].command, "npx -y fs .");
        assert!(found[1].is_gitpilot);
        assert!(!found[0].is_gitpilot);
    }

    #[test]
    fn opencode_keeps_its_servers_somewhere_else_and_shapes_them_differently() {
        let json: serde_json::Value = serde_json::from_str(
            r#"{"mcp":{"servers":{"play":{"type":"local","command":["bunx","@playwright/mcp"]}}}}"#,
        )
        .unwrap();
        let found = servers_in(&json, CodingTool::OpenCode);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].command, "bunx @playwright/mcp");
        assert_eq!(found[0].kind, "local");
        // The same document read as the other tool's says nothing, rather than guessing.
        assert!(servers_in(&json, CodingTool::ClaudeCode).is_empty());
    }

    #[test]
    fn a_config_that_is_missing_or_broken_lists_nothing_rather_than_failing() {
        for text in ["{}", r#"{"mcpServers":[]}"#, r#"{"mcpServers":null}"#, "[]"] {
            let json: serde_json::Value = serde_json::from_str(text).unwrap();
            assert!(
                servers_in(&json, CodingTool::ClaudeCode).is_empty(),
                "{text}"
            );
            assert!(servers_in(&json, CodingTool::OpenCode).is_empty(), "{text}");
        }
    }

    #[test]
    fn every_mcp_tool_gitpilot_would_offer_only_reads() {
        for (name, _) in MCP_TOOLS {
            for forbidden in [
                "commit_", "push", "pull", "reset", "discard", "delete", "write", "stage", "merge",
                "rebase", "set_", "create_", "remove_",
            ] {
                assert!(
                    !name.starts_with(forbidden),
                    "{name} starts with {forbidden}: this surface is read-only"
                );
            }
        }
    }

    #[tokio::test]
    async fn the_status_reads_the_machine_and_changes_nothing_on_it() {
        let before = CodingTool::ClaudeCode.config_path().map(|p| p.exists());
        let status = status("", "").await.unwrap();
        assert_eq!(status.arrives_in, ARRIVES_IN);
        assert_eq!(status.tools.len(), 2);
        assert_eq!(status.mcp_tools.len(), MCP_TOOLS.len());
        // Nothing was created by asking.
        assert_eq!(
            before,
            CodingTool::ClaudeCode.config_path().map(|p| p.exists())
        );
    }
}
