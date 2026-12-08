//! Reaching GitPilot from outside GitPilot: a command on the terminal, and an MCP server that
//! a coding agent can ask about a repository.
//!
//! **This is the framework, not the feature.** Everything here reads: it works out where each
//! piece would go on this machine, whether it is there already, and what installing it would
//! do, and hands that back as a plan the UI can show. Nothing writes a file, creates a link or
//! edits anybody's configuration -- that half lands in 0.8.5, on top of exactly these shapes.
//!
//! Why it is built this way round. Both features have the same risk, which is not the writing
//! but the guessing: a launcher dropped in a directory that isn't on PATH does nothing, and an
//! MCP entry written into the wrong file -- or on top of somebody's own -- is worse than no
//! entry at all. So the detection is the part worth having early, worth testing on its own, and
//! worth showing the user before anything is installed. When 0.8.5 adds the writing, each step
//! it performs is a `PlanStep` that was already on screen.
//!
//! The two of them:
//!
//! - **The command** (`gitpilot`): one small launcher on PATH, so `gitpilot .` opens the
//!   repository you are standing in, and `gitpilot status` prints what GitPilot would show.
//!   On Linux that is a file in `~/.local/bin`; on Windows a `.cmd` shim in a directory added
//!   to the user's PATH. The verbs are declared here (`CLI_VERBS`) so the UI, the documentation
//!   and 0.8.5's implementation cannot drift apart.
//! - **The MCP server**: GitPilot registered with Claude Code and OpenCode, so an agent can ask
//!   it what changed, what a commit did, or who is credited with a file, over the same code
//!   paths the app uses -- rather than the agent shelling out to git and parsing the output.

use std::path::PathBuf;

use serde::Serialize;
use ts_rs::TS;

use crate::cli;
use crate::error::AppResult;

/// What `gitpilot <verb>` will do. Declared once, so the UI and 0.8.5 agree about the surface.
pub const CLI_VERBS: &[(&str, &str)] = &[
    ("open", "Open a repository in GitPilot (`gitpilot open .`)."),
    (
        "status",
        "Print what Changes would show: the branch, and every changed file.",
    ),
    ("diff", "Print the diff of one file, or of everything."),
    (
        "commit",
        "Commit the staged changes, with the message you give it.",
    ),
    ("sync", "Fetch, then pull if it can fast-forward."),
    (
        "who",
        "Print who the commits behind a file's lines credit (`gitpilot who src/main.rs`).",
    ),
];

/// One thing installing would do. 0.8.5 performs these; today they are shown, not run.
#[derive(Debug, Clone, Serialize, TS, PartialEq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PlanStep {
    /// What it does, in a sentence a person can check.
    pub what: String,
    /// The file or directory it touches, as it is on this machine.
    pub where_: String,
    /// It would change a file that already exists, rather than create a new one.
    pub edits_existing: bool,
}

#[derive(Debug, Clone, Copy, Serialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum InstallState {
    /// Installed, and pointing at this GitPilot.
    Installed,
    /// Something is installed under that name, but it isn't this.
    Foreign,
    /// Not installed, and GitPilot knows where it would go.
    Ready,
    /// Not installed, and GitPilot can't tell where it would go on this machine.
    Unknown,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CliStatus {
    pub state: InstallState,
    /// The `gitpilot` already on PATH, if there is one.
    pub found_at: Option<String>,
    /// Where the launcher would be written.
    pub target: Option<String>,
    /// Whether that directory is on PATH as things stand. If it isn't, installing it there
    /// would do nothing useful, and 0.8.5 has to say so rather than quietly succeed.
    pub target_on_path: bool,
    pub verbs: Vec<PlanStep>,
    pub plan: Vec<PlanStep>,
}

/// An MCP host: a tool that can be told about an MCP server.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum McpHost {
    ClaudeCode,
    OpenCode,
}

impl McpHost {
    pub fn label(self) -> &'static str {
        match self {
            McpHost::ClaudeCode => "Claude Code",
            McpHost::OpenCode => "OpenCode",
        }
    }

    /// The file the host keeps its MCP servers in, under the user's home directory.
    ///
    /// Relative, and resolved against `home()` by the caller, so the test does not depend on
    /// whose machine it runs on.
    pub fn config_rel(self) -> &'static [&'static str] {
        match self {
            // Claude Code keeps user-level configuration in ~/.claude.json.
            McpHost::ClaudeCode => &[".claude.json"],
            // OpenCode follows the XDG layout.
            McpHost::OpenCode => &[".config", "opencode", "opencode.json"],
        }
    }
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct McpStatus {
    pub host: McpHost,
    pub label: String,
    /// The host itself is installed on this machine.
    pub host_installed: bool,
    /// Where its MCP servers are configured, if GitPilot can work it out.
    pub config: Option<String>,
    /// That file exists already, so installing would edit it rather than create it.
    pub config_exists: bool,
    pub state: InstallState,
    pub plan: Vec<PlanStep>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct ExtendStatus {
    pub cli: CliStatus,
    pub mcp: Vec<McpStatus>,
    /// The tools GitPilot would expose over MCP, named and described.
    pub mcp_tools: Vec<PlanStep>,
    /// The release this is being built for. Shown so nobody mistakes the plan for the feature.
    pub arrives_in: String,
}

/// The name GitPilot registers itself under, in every host.
pub const MCP_SERVER_NAME: &str = "gitpilot";

/// The read-only tools GitPilot would offer an agent. Read-only on purpose: an agent that can
/// ask what changed is useful, and one that can commit on its own behalf is a different
/// decision, to be taken separately and not smuggled in with this.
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

/// Where a user-owned executable goes on this platform, and whether PATH already includes it.
fn cli_target() -> Option<(PathBuf, bool)> {
    let home = cli::home()?;
    let dir = if cfg!(windows) {
        home.join("AppData")
            .join("Local")
            .join("GitPilot")
            .join("bin")
    } else {
        home.join(".local").join("bin")
    };
    let on_path = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).any(|d| d == dir))
        .unwrap_or(false);
    Some((dir, on_path))
}

fn step(what: &str, where_: impl Into<String>, edits_existing: bool) -> PlanStep {
    PlanStep {
        what: what.to_string(),
        where_: where_.into(),
        edits_existing,
    }
}

fn shown(p: &std::path::Path) -> String {
    p.display().to_string()
}

/// Everything known about the command and the MCP registrations, without changing any of it.
pub fn status() -> AppResult<ExtendStatus> {
    let exe = std::env::current_exe().ok();
    let name = if cfg!(windows) {
        "gitpilot.cmd"
    } else {
        "gitpilot"
    };

    let found = cli::locate("", "gitpilot", Vec::new());
    let target = cli_target();
    let mut plan = Vec::new();
    if let Some((dir, on_path)) = &target {
        let file = dir.join(name);
        plan.push(step(
            "Write a small launcher that starts GitPilot's command line",
            shown(&file),
            file.exists(),
        ));
        if let Some(e) = &exe {
            plan.push(step("Point it at this GitPilot", shown(e), false));
        }
        if !on_path {
            plan.push(step(
                "Add that directory to your PATH, so the shell can find it",
                if cfg!(windows) {
                    "Your user PATH"
                } else {
                    "Your shell's profile"
                },
                true,
            ));
        }
    }

    let state = match (&found, &target) {
        // Something answers to the name. Whether it is ours is a question for 0.8.5, which can
        // ask it what it is; until then GitPilot does not claim it either way.
        (Some(_), _) => InstallState::Foreign,
        (None, Some(_)) => InstallState::Ready,
        (None, None) => InstallState::Unknown,
    };

    let cli = CliStatus {
        state,
        found_at: found.as_ref().map(|(p, _)| shown(p)),
        target: target.as_ref().map(|(d, _)| shown(&d.join(name))),
        target_on_path: target.as_ref().map(|(_, on)| *on).unwrap_or(false),
        verbs: CLI_VERBS
            .iter()
            .map(|(v, d)| step(d, format!("gitpilot {v}"), false))
            .collect(),
        plan,
    };

    let home = cli::home();
    let mcp = [McpHost::ClaudeCode, McpHost::OpenCode]
        .into_iter()
        .map(|host| {
            let config = home.as_ref().map(|h| {
                let mut p = h.clone();
                for seg in host.config_rel() {
                    p = p.join(seg);
                }
                p
            });
            let exists = config.as_ref().map(|p| p.exists()).unwrap_or(false);
            let host_installed = match host {
                McpHost::ClaudeCode => cli::locate("", "claude", Vec::new()).is_some(),
                McpHost::OpenCode => cli::locate("", "opencode", Vec::new()).is_some(),
            };
            let plan = config
                .as_ref()
                .map(|p| {
                    vec![
                        step(
                            &format!("Add a “{MCP_SERVER_NAME}” MCP server to {}", host.label()),
                            shown(p),
                            exists,
                        ),
                        step(
                            "Leave every other server in that file exactly as it is",
                            shown(p),
                            true,
                        ),
                    ]
                })
                .unwrap_or_default();
            McpStatus {
                host,
                label: host.label().to_string(),
                host_installed,
                config: config.as_ref().map(|p| shown(p)),
                config_exists: exists,
                // Reading the file to see whether we are in it is 0.8.5's job; it has to parse
                // it to write it anyway, and parsing it only to answer this would be the same
                // work done twice and kept in step by hand.
                state: if config.is_some() {
                    InstallState::Ready
                } else {
                    InstallState::Unknown
                },
                plan,
            }
        })
        .collect();

    Ok(ExtendStatus {
        cli,
        mcp,
        mcp_tools: MCP_TOOLS
            .iter()
            .map(|(n, d)| step(d, (*n).to_string(), false))
            .collect(),
        arrives_in: "0.8.5".to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_command_surface_is_declared_once_and_reads_properly() {
        assert!(CLI_VERBS.len() >= 4);
        for (verb, help) in CLI_VERBS {
            assert!(!verb.contains(' '), "a verb is one word: {verb}");
            assert!(help.ends_with('.'), "{verb}'s help should be a sentence");
        }
        // The one everybody will try first.
        assert!(CLI_VERBS.iter().any(|(v, _)| *v == "open"));
    }

    #[test]
    fn every_mcp_tool_only_reads() {
        // An agent that can ask what changed is useful; one that can commit on its own behalf
        // is a separate decision, and this list is the place it would have been smuggled in.
        for (name, _) in MCP_TOOLS {
            for forbidden in [
                "commit_", "push", "pull", "reset", "discard", "delete", "write", "stage", "merge",
                "rebase", "set_", "create_", "remove_",
            ] {
                assert!(
                    !name.starts_with(forbidden),
                    "{name} sounds like it changes something"
                );
            }
        }
    }

    #[test]
    fn each_host_has_a_config_path_under_the_home_directory() {
        for host in [McpHost::ClaudeCode, McpHost::OpenCode] {
            let rel = host.config_rel();
            assert!(!rel.is_empty());
            assert!(!host.label().is_empty());
            // Relative, so the status can be worked out for whoever is logged in.
            for seg in rel {
                assert!(
                    !seg.starts_with('/') && !seg.contains(':'),
                    "{seg} is absolute"
                );
            }
        }
    }

    #[test]
    fn the_status_reads_the_machine_and_changes_nothing_on_it() {
        let before = cli_target().map(|(d, _)| d.exists());
        let s = status().expect("a status is always available");

        assert_eq!(s.arrives_in, "0.8.5");
        assert_eq!(s.mcp.len(), 2);
        assert_eq!(s.verbs_len(), CLI_VERBS.len());
        assert_eq!(s.mcp_tools.len(), MCP_TOOLS.len());
        // Nothing was created by asking.
        assert_eq!(before, cli_target().map(|(d, _)| d.exists()));
        // And the plan says where, not just what.
        for m in &s.mcp {
            for p in &m.plan {
                assert!(!p.where_.is_empty());
            }
        }
    }

    impl ExtendStatus {
        fn verbs_len(&self) -> usize {
            self.cli.verbs.len()
        }
    }
}
