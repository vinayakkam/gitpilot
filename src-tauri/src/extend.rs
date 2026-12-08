//! Setting up the coding tools, the MCP servers they talk to, and GitPilot as one of them.
//!
//! It reads first and does second, and the doing is always behind a button that already showed
//! the command. The risk in a feature like this is not the writing, it is the guessing: the
//! wrong package name installs something nobody asked for, and an MCP entry written into the
//! wrong file -- or on top of somebody's own -- is worse than no entry at all. So every step is
//! a `PlanStep` on the screen before it runs, and an `InstallReport` with the exact command
//! afterwards.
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

/// The name GitPilot would register itself under, in every host.
pub const MCP_SERVER_NAME: &str = "gitpilot";

/// Whether GitPilot will actually set anything up yet, and the release where it will.
///
/// The doing half is written, tested and merged; it is switched off. 0.8.3 ships the page that
/// reads this machine and shows, command by command, what setting the tools up will do, and
/// 0.8.5 turns this constant on. One line, so there is no half-wired state to reason about and
/// no second implementation sitting on a branch going stale.
pub const INSTALLING: bool = false;
pub const ARRIVES_IN: &str = "0.8.5";

/// The refusal every doing function gives while `INSTALLING` is off.
fn not_yet() -> AppError {
    AppError::new(
        ErrorKind::InvalidInput,
        format!(
            "Setting the coding tools up arrives in GitPilot {ARRIVES_IN}. This version shows what it would do, and does none of it."
        ),
    )
}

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
    /// Whether the buttons do anything yet. False until 0.8.5.
    pub installing: bool,
    /// This is Windows, where GitPilot can install Node.js itself. Asked of the build rather
    /// than of the webview's user agent, which is a string a page can be lied to about.
    pub windows: bool,
    /// The release that turns the plan into a feature.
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
        installing: INSTALLING,
        windows: cfg!(windows),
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
        assert_eq!(status.tools.len(), 2);
        assert_eq!(status.mcp_tools.len(), MCP_TOOLS.len());
        // Nothing was created by asking.
        assert_eq!(
            before,
            CodingTool::ClaudeCode.config_path().map(|p| p.exists())
        );
    }
}

// ---------------------------------------------------------------------------------------------
// Doing it. Everything above reports; everything below changes the machine, and only when the
// user has pressed the button that names what it will do.
// ---------------------------------------------------------------------------------------------

/// How long an install may run before GitPilot stops waiting. npm fetching a package on a slow
/// line is minutes, not seconds, and a timeout that fires first is worse than no timeout.
const INSTALL_TIMEOUT: Duration = Duration::from_secs(600);
/// How long telling a tool about one server may take.
const REGISTER_TIMEOUT: Duration = Duration::from_secs(90);

/// What a step of an install did, as it happens: the UI shows these in order.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct InstallReport {
    /// What ran, in a sentence.
    pub what: String,
    /// The command, as it was run: the program and its arguments, nothing interpreted.
    pub ran: String,
    pub ok: bool,
    /// The useful end of the output, never the whole log.
    pub output: String,
}

/// Where npm ends up on Windows when the user has not put it on PATH themselves.
fn npm_known() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if cfg!(windows) {
        for var in ["ProgramFiles", "ProgramW6432", "LOCALAPPDATA", "APPDATA"] {
            if let Some(base) = std::env::var_os(var) {
                let base = PathBuf::from(base);
                out.push(base.join("nodejs").join("npm.cmd"));
                out.push(base.join("Programs").join("nodejs").join("npm.cmd"));
                out.push(base.join("npm").join("npm.cmd"));
            }
        }
    } else if let Some(home) = cli::home() {
        out.push(PathBuf::from("/usr/local/bin/npm"));
        out.push(PathBuf::from("/usr/bin/npm"));
        out.push(home.join(".local").join("bin").join("npm"));
        out.push(home.join(".nvm").join("current").join("bin").join("npm"));
    }
    out
}

/// Where a globally installed npm binary ends up, for finding a tool straight after installing
/// it -- the PATH this process started with will not have changed.
fn tool_known(tool: CodingTool) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let bin = tool.bin();
    if cfg!(windows) {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            out.push(
                PathBuf::from(&appdata)
                    .join("npm")
                    .join(format!("{bin}.cmd")),
            );
            out.push(
                PathBuf::from(&appdata)
                    .join("npm")
                    .join(format!("{bin}.ps1")),
            );
        }
        if let Some(pf) = std::env::var_os("ProgramFiles") {
            out.push(PathBuf::from(pf).join("nodejs").join(format!("{bin}.cmd")));
        }
    } else if let Some(home) = cli::home() {
        out.push(PathBuf::from("/usr/local/bin").join(bin));
        out.push(home.join(".local").join("bin").join(bin));
        out.push(home.join(".npm-global").join("bin").join(bin));
    }
    out
}

/// npm, wherever it is: PATH first, then the places an installer puts it.
pub fn find_npm() -> Option<PathBuf> {
    which::which(npm_bin())
        .ok()
        .or_else(|| npm_known().into_iter().find(|p| p.is_file()))
}

/// Runs one program with a fixed argument vector. No shell, ever, on any platform: the
/// arguments here come from a list this module owns plus names the user typed, and a shell is
/// the one thing that would turn the second of those into a problem.
async fn run(program: &PathBuf, args: &[&str], timeout: Duration) -> (bool, String) {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let started = cmd.output();
    match tokio::time::timeout(timeout, started).await {
        Err(_) => (
            false,
            format!(
                "It was still running after {} minutes, so GitPilot stopped waiting. It may yet finish on its own.",
                timeout.as_secs() / 60
            ),
        ),
        Ok(Err(e)) => (false, format!("Couldn't start it: {e}")),
        Ok(Ok(out)) => {
            let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            // npm says plenty on stderr while succeeding, so the two are kept together and the
            // exit status is what decides.
            let both = [stdout, stderr]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join("\n");
            (out.status.success(), tail(&both, 14))
        }
    }
}

/// The last `lines` lines: an npm install prints pages, and the end is the part that says what
/// happened.
fn tail(text: &str, lines: usize) -> String {
    let all: Vec<&str> = text.lines().collect();
    all[all.len().saturating_sub(lines)..]
        .join("\n")
        .trim()
        .to_string()
}

fn report(
    what: &str,
    program: &std::path::Path,
    args: &[&str],
    ok: bool,
    output: String,
) -> InstallReport {
    InstallReport {
        what: what.to_string(),
        ran: format!("{} {}", program.display(), args.join(" ")),
        ok,
        output,
    }
}

/// Installs Node.js on Windows, with winget, when npm isn't there.
///
/// Windows is the platform where "install Node first" is a dead end for the person this app is
/// for, and it is also the one platform with a package manager that is present by default and
/// takes a fixed argument vector. Elsewhere GitPilot says what to install rather than reaching
/// for sudo: a desktop Git client is not a thing that should be installing system packages.
#[cfg(windows)]
async fn install_node() -> AppResult<InstallReport> {
    let winget = which::which("winget.exe")
        .or_else(|_| which::which("winget"))
        .map_err(|_| {
            AppError::new(
                ErrorKind::PathNotFound,
                "Node.js isn't installed, and neither is winget, so GitPilot can't install it for you.",
            )
            .with_detail("Install Node.js from https://nodejs.org and then try again.")
        })?;
    let args = [
        "install",
        "--id",
        "OpenJS.NodeJS.LTS",
        "--exact",
        "--silent",
        "--accept-package-agreements",
        "--accept-source-agreements",
    ];
    let (ok, output) = run(&winget, &args, INSTALL_TIMEOUT).await;
    Ok(report(
        "Install Node.js, which brings npm",
        &winget,
        &args,
        ok,
        output,
    ))
}

#[cfg(not(windows))]
async fn install_node() -> AppResult<InstallReport> {
    Err(AppError::new(
        ErrorKind::PathNotFound,
        "npm isn't on this machine, and GitPilot doesn't install system packages here.",
    )
    .with_detail(
        "Install Node.js with your distribution's package manager, or from https://nodejs.org, and try again.",
    ))
}

/// Installs one coding tool, bringing Node.js along on Windows if it has to.
///
/// Returns every step it took, in order, each with the command it ran and what came back --
/// including the ones that failed. An install that goes wrong half way should leave the user
/// knowing exactly which half.
pub async fn install(tool: CodingTool) -> AppResult<Vec<InstallReport>> {
    if !INSTALLING {
        return Err(not_yet());
    }
    let mut steps = Vec::new();
    let npm = match find_npm() {
        Some(p) => p,
        None => {
            let step = install_node().await?;
            let ok = step.ok;
            steps.push(step);
            if !ok {
                return Ok(steps);
            }
            // winget has just put npm somewhere this process's PATH has never heard of, so it
            // is looked for where an installer puts it rather than where PATH says.
            match npm_known()
                .into_iter()
                .find(|p| p.is_file())
                .or_else(find_npm)
            {
                Some(p) => p,
                None => {
                    steps.push(InstallReport {
                        what: "Find npm after installing Node.js".into(),
                        ran: String::new(),
                        ok: false,
                        output: "Node.js was installed but npm isn't where GitPilot expected it. Open a new terminal, or restart GitPilot, and try again.".into(),
                    });
                    return Ok(steps);
                }
            }
        }
    };

    let args = ["install", "-g", tool.package()];
    let (ok, output) = run(&npm, &args, INSTALL_TIMEOUT).await;
    steps.push(report(
        &format!("Install {} for your user", tool.label()),
        &npm,
        &args,
        ok,
        output,
    ));
    if !ok {
        return Ok(steps);
    }

    // Prove it: a package manager that says it worked and a tool that doesn't run are two
    // different things, and the second is the one the user would meet later.
    let found = cli::locate("", tool.bin(), tool_known(tool));
    match found {
        Some((path, _)) => {
            let version = version_of(&path.display().to_string()).await;
            steps.push(InstallReport {
                what: format!("Check {} runs", tool.label()),
                ran: format!("{} --version", path.display()),
                ok: true,
                output: version.unwrap_or_else(|| "installed".into()),
            });
        }
        None => steps.push(InstallReport {
            what: format!("Check {} runs", tool.label()),
            ran: String::new(),
            ok: false,
            output: format!(
                "npm said it installed {}, but it isn't on PATH yet. Open a new terminal, or restart GitPilot, and it should be there.",
                tool.label()
            ),
        }),
    }
    Ok(steps)
}

/// Where a tool's executable is, including the places npm puts one it has just installed.
fn tool_bin(tool: CodingTool, configured: &str) -> AppResult<PathBuf> {
    cli::locate(configured, tool.bin(), tool_known(tool))
        .map(|(p, _)| p)
        .ok_or_else(|| {
            AppError::new(
                ErrorKind::PathNotFound,
                format!(
                    "{} isn't installed, so GitPilot can't set a server up in it.",
                    tool.label()
                ),
            )
        })
}

/// Tells a tool about an MCP server, through that tool's own command.
///
/// Through its command rather than its configuration file on purpose: those files hold the
/// user's own work, and a merge GitPilot got slightly wrong would be a config nobody can
/// explain. The tool knows its own format; GitPilot knows what the user asked for.
pub async fn mcp_add(
    tool: CodingTool,
    server: &NewMcpServer,
    configured: &str,
) -> AppResult<InstallReport> {
    if !INSTALLING {
        return Err(not_yet());
    }
    check_name(&server.name)?;
    check_command(&server.command, &server.args)?;
    let bin = tool_bin(tool, configured)?;
    let name = server.name.trim().to_string();
    let command = server.command.trim().to_string();
    let (args, body): (Vec<String>, String) = match tool {
        CodingTool::ClaudeCode => {
            // One JSON argument, built here rather than pasted together, so a space or a quote
            // in an argument cannot change what gets registered.
            let json = serde_json::json!({
                "type": "stdio",
                "command": command,
                "args": server.args,
            })
            .to_string();
            (
                vec![
                    "mcp".into(),
                    "add-json".into(),
                    name.clone(),
                    json.clone(),
                    "--scope".into(),
                    "user".into(),
                ],
                json,
            )
        }
        CodingTool::OpenCode => {
            let mut a: Vec<String> = vec![
                "mcp".into(),
                "add".into(),
                name.clone(),
                "--global".into(),
                "--".into(),
                command.clone(),
            ];
            a.extend(server.args.iter().cloned());
            (a, String::new())
        }
    };
    let _ = body;
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let (ok, output) = run(&bin, &refs, REGISTER_TIMEOUT).await;
    Ok(report(
        &format!("Tell {} about “{name}”", tool.label()),
        &bin,
        &refs,
        ok,
        output,
    ))
}

/// Takes one MCP server back out, again through the tool's own command.
pub async fn mcp_remove(
    tool: CodingTool,
    name: &str,
    configured: &str,
) -> AppResult<InstallReport> {
    if !INSTALLING {
        return Err(not_yet());
    }
    check_name(name)?;
    let bin = tool_bin(tool, configured)?;
    let name = name.trim().to_string();
    let args: Vec<String> = match tool {
        CodingTool::ClaudeCode => vec![
            "mcp".into(),
            "remove".into(),
            name.clone(),
            "--scope".into(),
            "user".into(),
        ],
        CodingTool::OpenCode => vec![
            "mcp".into(),
            "remove".into(),
            name.clone(),
            "--global".into(),
        ],
    };
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let (ok, output) = run(&bin, &refs, REGISTER_TIMEOUT).await;
    Ok(report(
        &format!("Take “{name}” back out of {}", tool.label()),
        &bin,
        &refs,
        ok,
        output,
    ))
}

/// Registers GitPilot itself with a tool, as the server it would be.
pub async fn register_self(tool: CodingTool, configured: &str) -> AppResult<InstallReport> {
    let exe = std::env::current_exe().map_err(|e| {
        AppError::new(
            ErrorKind::PathNotFound,
            "GitPilot can't work out where it is installed.",
        )
        .with_detail(e.to_string())
    })?;
    mcp_add(
        tool,
        &NewMcpServer {
            name: MCP_SERVER_NAME.to_string(),
            command: exe.display().to_string(),
            args: vec!["mcp".to_string()],
        },
        configured,
    )
    .await
}

#[cfg(test)]
mod doing_tests {
    use super::*;

    #[test]
    fn npm_is_looked_for_where_an_installer_puts_it_as_well_as_on_path() {
        let known = npm_known();
        assert!(!known.is_empty());
        assert!(known.iter().all(|p| p.file_name().is_some()));
        // Nothing here is a bare name that would be resolved against the current directory.
        assert!(known.iter().all(|p| p.is_absolute()));
    }

    #[test]
    fn a_tool_is_looked_for_where_npm_global_puts_it() {
        for tool in [CodingTool::ClaudeCode, CodingTool::OpenCode] {
            let known = tool_known(tool);
            assert!(known.iter().all(|p| p.is_absolute()));
            assert!(
                known
                    .iter()
                    .all(|p| p.to_string_lossy().contains(tool.bin())),
                "every known location should be that tool's own binary"
            );
        }
    }

    #[test]
    fn the_tail_keeps_the_end_of_a_long_output() {
        let text = (1..=100)
            .map(|i| i.to_string())
            .collect::<Vec<_>>()
            .join("\n");
        assert_eq!(tail(&text, 3), "98\n99\n100");
        assert_eq!(tail("one line", 10), "one line");
        assert_eq!(tail("", 10), "");
    }

    #[tokio::test]
    async fn nothing_is_set_up_while_the_gate_is_off() {
        // The whole of 0.8.3's promise, as a test: the code is here and it does not run.
        // Asserting on a constant is the point -- clippy is told so rather than worked around.
        #[allow(clippy::assertions_on_constants)]
        {
            assert!(!INSTALLING, "turning this on is a release of its own");
        }
        let server = NewMcpServer {
            name: "files".into(),
            command: "npx".into(),
            args: vec!["-y".into(), "fs".into()],
        };
        for e in [
            install(CodingTool::ClaudeCode).await.unwrap_err(),
            mcp_add(CodingTool::ClaudeCode, &server, "")
                .await
                .unwrap_err(),
            mcp_remove(CodingTool::OpenCode, "files", "")
                .await
                .unwrap_err(),
            register_self(CodingTool::OpenCode, "").await.unwrap_err(),
        ] {
            assert_eq!(e.kind, ErrorKind::InvalidInput);
            assert!(e.message.contains(ARRIVES_IN), "{}", e.message);
        }
    }

    /// What the checks do once the gate is on: they run before anything else, so a name the
    /// user got wrong never reaches a command line.
    #[test]
    fn the_checks_that_guard_the_doing_run_before_it() {
        assert!(check_name("two words").is_err());
        assert!(check_command(
            "npx",
            &["a
b"
            .into()]
        )
        .is_err());
        assert!(check_name("files").is_ok() && check_command("npx", &["-y".into()]).is_ok());
    }

    #[tokio::test]
    async fn a_command_that_cannot_start_is_a_failed_step_rather_than_a_crash() {
        let missing = PathBuf::from("/definitely/not/here/xyzzy");
        let (ok, output) = run(&missing, &["--version"], Duration::from_secs(5)).await;
        assert!(!ok);
        assert!(!output.is_empty());
    }
}
