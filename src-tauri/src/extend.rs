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
//!   shelling out to git and parsing the output. The tools it offers (`mcp.rs`) are read-only on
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

/// The name GitPilot registers itself under, in every host.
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

    /// The package's name without a version: `@anthropic-ai/claude-code`.
    fn package_name(self) -> &'static str {
        let p = self.package();
        match p.rfind('@') {
            Some(i) if i > 0 => &p[..i],
            _ => p,
        }
    }

    /// Lets this one package's own install script run under npm 12 (see `install`).
    fn allow_scripts(self) -> String {
        format!("--allow-scripts={}", self.package_name())
    }

    /// `install -g <package> --allow-scripts=<name>`, for showing.
    fn install_args(self) -> String {
        format!("install -g {} {}", self.package(), self.allow_scripts())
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
        self.config_candidates()[0]
    }

    /// Every file the tool may keep its servers in, the one it writes first. OpenCode reads
    /// `opencode.jsonc` as readily as `opencode.json`, and people who comment their config use it.
    fn config_candidates(self) -> &'static [&'static [&'static str]] {
        match self {
            // User-scope servers live under the top-level `mcpServers` key.
            CodingTool::ClaudeCode => &[&[".claude.json"]],
            CodingTool::OpenCode => &[
                &[".config", "opencode", "opencode.json"],
                &[".config", "opencode", "opencode.jsonc"],
            ],
        }
    }

    fn config_paths(self) -> Vec<PathBuf> {
        let Some(home) = cli::home() else {
            return Vec::new();
        };
        self.config_candidates()
            .iter()
            .map(|parts| parts.iter().fold(home.clone(), |p, part| p.join(part)))
            .collect()
    }

    /// The file that is there, or the one the tool would create.
    fn config_path(self) -> Option<PathBuf> {
        let all = self.config_paths();
        all.iter()
            .find(|p| p.is_file())
            .cloned()
            .or_else(|| all.into_iter().next())
    }

    /// What GitPilot runs to tell this tool about a server, for showing before it is run. The
    /// real thing is an argument vector (`add_args`); this is the same words joined for reading.
    /// Secret values are not masked here: callers mask with the server's own list.
    pub fn add_command(self, name: &str, transport: &McpTransport) -> String {
        let parts = self.add_args(name, transport);
        match self {
            // The JSON is one argument; quoted here so the line reads as one.
            CodingTool::ClaudeCode => format!(
                "claude {} {} {} '{}' {}",
                parts[0],
                parts[1],
                parts[2],
                parts[3],
                parts[4..].join(" ")
            ),
            CodingTool::OpenCode => format!(
                "opencode {}",
                parts
                    .iter()
                    .map(|p| if p.contains(' ') {
                        format!("'{p}'")
                    } else {
                        p.clone()
                    })
                    .collect::<Vec<_>>()
                    .join(" ")
            ),
        }
    }

    /// The arguments that tell this tool about a server. Checked against Claude Code 2.1.325 and
    /// OpenCode 2.5.0 as installed (in a throwaway home), not only against their documentation.
    fn add_args(self, name: &str, transport: &McpTransport) -> Vec<String> {
        let pairs = |kv: &[KeyValue]| {
            kv.iter()
                .map(|p| (p.key.trim().to_string(), serde_json::json!(p.value)))
                .collect::<serde_json::Map<_, _>>()
        };
        match self {
            CodingTool::ClaudeCode => {
                // One JSON argument, built rather than pasted together, so a space or a quote in
                // an argument cannot change what gets registered.
                let json = match transport {
                    McpTransport::Stdio { command, args, env } => {
                        let mut j = serde_json::json!({
                            "type": "stdio",
                            "command": command.trim(),
                            "args": args,
                        });
                        if !env.is_empty() {
                            j["env"] = serde_json::Value::Object(pairs(env));
                        }
                        j
                    }
                    McpTransport::Remote { url, headers } => {
                        let mut j = serde_json::json!({ "type": "http", "url": url.trim() });
                        if !headers.is_empty() {
                            j["headers"] = serde_json::Value::Object(pairs(headers));
                        }
                        j
                    }
                }
                .to_string();
                vec![
                    "mcp".into(),
                    "add-json".into(),
                    name.into(),
                    json,
                    "--scope".into(),
                    "user".into(),
                ]
            }
            CodingTool::OpenCode => {
                let mut a: Vec<String> =
                    vec!["mcp".into(), "add".into(), name.into(), "--global".into()];
                // `--env` and `--header` take one `name=value` each, repeated; OpenCode splits on
                // the first `=`, so a value may hold one of its own.
                match transport {
                    McpTransport::Stdio { command, args, env } => {
                        for p in env {
                            a.push("--env".into());
                            a.push(format!("{}={}", p.key.trim(), p.value));
                        }
                        a.push("--".into());
                        a.push(command.trim().into());
                        a.extend(args.iter().cloned());
                    }
                    McpTransport::Remote { url, headers } => {
                        a.push("--url".into());
                        a.push(url.trim().into());
                        for p in headers {
                            a.push("--header".into());
                            a.push(format!("{}={}", p.key.trim(), p.value));
                        }
                    }
                }
                a
            }
        }
    }

    /// The `mcp add` flags this server needs, for checking against the installed tool's own
    /// `--help` (OpenCode only: its flags arrived over 2.x, and an older one rejects them).
    fn flags_needed(self, transport: &McpTransport) -> Vec<&'static str> {
        if self != CodingTool::OpenCode {
            return Vec::new();
        }
        match transport {
            McpTransport::Stdio { env, .. } if !env.is_empty() => vec!["--env"],
            McpTransport::Stdio { .. } => Vec::new(),
            McpTransport::Remote { headers, .. } if !headers.is_empty() => {
                vec!["--url", "--header"]
            }
            McpTransport::Remote { .. } => vec!["--url"],
        }
    }

    /// Where it is, if it is installed: Settings first, then PATH, then where its installers put it.
    pub fn locate(self, configured: &str) -> Option<(PathBuf, &'static str)> {
        match self {
            CodingTool::ClaudeCode => crate::claude_code::locate(configured),
            CodingTool::OpenCode => crate::opencode::locate(configured),
        }
    }

    /// Whether the tool has a command for taking a server back out. OpenCode 2.2 has `mcp add`
    /// and no `mcp remove`, and GitPilot does not edit a tool's own file to make up for that.
    pub fn can_remove(self) -> bool {
        match self {
            CodingTool::ClaudeCode => true,
            CodingTool::OpenCode => false,
        }
    }
}

/// One thing setting up will do, shown before the button that does it is pressed.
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
    /// The tool has its own command for taking a server out again (OpenCode doesn't).
    pub can_remove: bool,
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
    /// This is Windows, where GitPilot can install Node.js itself. Asked of the build rather
    /// than of the webview's user agent, which is a string a page can be lied to about.
    pub windows: bool,
    /// The tools can be installed without Node.js, straight from their makers' own downloads
    /// (Linux): `install` does that unless npm is asked for.
    pub direct: bool,
    /// When npm is missing on Linux: the one command that installs Node.js on this
    /// distribution, for the page to show with a Copy button. GitPilot never runs it.
    pub node_hint: Option<NodeHint>,
}

/// How to install Node.js (and npm) on this Linux distribution.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NodeHint {
    /// The distribution, as it names itself (`NAME` in os-release).
    pub distro: String,
    /// The command to type, with `sudo`: installing a system package is the user's call.
    pub command: String,
}

/// The Node.js install command for an `/etc/os-release`, matched on `ID` and `ID_LIKE` so a
/// derivative (CachyOS, Pop!_OS, Rocky) gets its parent's package manager. `None` when the
/// distribution is not one of these: the page then points at nodejs.org instead of guessing.
pub fn node_hint_for(os_release: &str) -> Option<NodeHint> {
    let field = |key: &str| {
        os_release
            .lines()
            .find_map(|l| l.trim().strip_prefix(key)?.strip_prefix('='))
            .map(|v| v.trim().trim_matches('"').trim_matches('\'').to_string())
    };
    let ids = format!(
        "{} {}",
        field("ID").unwrap_or_default(),
        field("ID_LIKE").unwrap_or_default()
    )
    .to_lowercase();
    let is = |w: &str| ids.split_whitespace().any(|x| x == w);
    let command = if is("arch") {
        "sudo pacman -S --needed nodejs npm"
    } else if is("debian") || is("ubuntu") {
        "sudo apt install nodejs npm"
    } else if is("fedora") || is("rhel") || is("centos") {
        "sudo dnf install nodejs npm"
    } else if is("opensuse") || is("suse") || ids.contains("opensuse") {
        "sudo zypper install nodejs npm"
    } else if is("alpine") {
        "sudo apk add nodejs npm"
    } else {
        return None;
    };
    Some(NodeHint {
        distro: field("NAME")
            .or_else(|| field("ID"))
            .unwrap_or_else(|| "Linux".into()),
        command: command.to_string(),
    })
}

fn node_hint() -> Option<NodeHint> {
    if cfg!(windows) {
        return None;
    }
    ["/etc/os-release", "/usr/lib/os-release"]
        .iter()
        .find_map(|p| std::fs::read_to_string(p).ok())
        .and_then(|text| node_hint_for(&text))
}

/// One `name=value`: an environment variable for a local server, a header for a remote one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export)]
pub struct KeyValue {
    pub key: String,
    pub value: String,
}

/// How a coding tool reaches a server: a program it starts, or an address it calls.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export)]
pub enum McpTransport {
    /// A program the tool starts and talks to over stdio.
    Stdio {
        /// The executable: `npx`, `uvx`, a path.
        command: String,
        /// Its arguments, already split: never a string to be handed to a shell.
        #[serde(default)]
        args: Vec<String>,
        /// Environment variables for it (an API key, a setting).
        #[serde(default)]
        env: Vec<KeyValue>,
    },
    /// A server somewhere else, over streamable HTTP.
    Remote {
        /// `https://…`, or `http://` to this computer only.
        url: String,
        #[serde(default)]
        headers: Vec<KeyValue>,
    },
}

/// A server the user is asking for, as typed. Checked here before anything is run.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct NewMcpServer {
    pub name: String,
    pub transport: McpTransport,
    /// Values the user typed into fields marked secret (an API key, a token). They still reach
    /// the tool -- that is the point -- but every command shown or reported masks them.
    #[serde(default)]
    pub secrets: Vec<String>,
}

impl NewMcpServer {
    /// A local server with no environment and nothing secret.
    pub fn stdio(name: &str, command: &str, args: &[&str]) -> Self {
        NewMcpServer {
            name: name.into(),
            transport: McpTransport::Stdio {
                command: command.into(),
                args: args.iter().map(|a| a.to_string()).collect(),
                env: Vec::new(),
            },
            secrets: Vec::new(),
        }
    }
}

/// What a masked secret looks like on screen.
pub const MASK: &str = "••••••";

/// `text` with every secret replaced by [`MASK`], both as typed and as it reads once escaped
/// inside the JSON argument Claude Code is given.
pub fn mask(text: &str, secrets: &[String]) -> String {
    let mut out = text.to_string();
    let mut all: Vec<String> = Vec::new();
    for s in secrets.iter().filter(|s| !s.is_empty()) {
        all.push(s.clone());
        let escaped = serde_json::to_string(s).unwrap_or_default();
        let escaped = escaped.trim_matches('"').to_string();
        if escaped != *s {
            all.push(escaped);
        }
    }
    // Longest first, so a secret that contains another is masked whole.
    all.sort_by_key(|s| std::cmp::Reverse(s.len()));
    for s in all {
        out = out.replace(&s, MASK);
    }
    out
}

/// The read-only tools GitPilot offers an agent (`gitpilot mcp`, see `mcp.rs`).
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

/// The command and its arguments, checked before they are ever shown as a plan or run.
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

/// A remote server's address: `https://` anywhere, `http://` only to this computer (a server
/// someone runs locally), and never with a user name or password in it -- those belong in a
/// header, where they can be marked secret.
pub fn check_url(url: &str) -> AppResult<()> {
    let u = url.trim();
    if u.is_empty() {
        return Err(bad("Give the server's address."));
    }
    if u.len() > 2048 {
        return Err(bad("That address is too long."));
    }
    let parsed = reqwest::Url::parse(u)
        .map_err(|_| bad("That isn't a web address. It should start with https://"))?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(bad(
            "Put the sign-in in a header rather than in the address, so it can be kept secret.",
        ));
    }
    let host = parsed.host_str().unwrap_or_default().to_ascii_lowercase();
    let local = matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]");
    match parsed.scheme() {
        "https" if !host.is_empty() => Ok(()),
        "http" if local => Ok(()),
        "http" => Err(bad(
            "Use https:// for a server on another computer. Plain http:// is only for one on this computer (localhost).",
        )),
        _ => Err(bad("The address should start with https://")),
    }
}

/// Environment variables or headers. Names are kept to what every tool and shell accepts; values
/// may hold anything but a line break, which would let one value become two.
fn check_pairs(pairs: &[KeyValue], header: bool) -> AppResult<()> {
    if pairs.len() > 32 {
        return Err(bad("That is more settings than a server should need."));
    }
    let mut seen = std::collections::HashSet::new();
    for p in pairs {
        let k = p.key.trim();
        let ok_name = if header {
            !k.is_empty() && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
        } else {
            k.chars()
                .next()
                .is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
                && k.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
        };
        if !ok_name {
            return Err(bad(if header {
                "A header name can hold letters, numbers and dashes."
            } else {
                "A variable name starts with a letter and holds letters, numbers and underscores."
            }));
        }
        if k.len() > 128 || p.value.len() > 8192 {
            return Err(bad("That setting is too long."));
        }
        if p.value.contains(['\0', '\n', '\r']) {
            return Err(bad("A setting's value can't contain line breaks."));
        }
        if !seen.insert(k.to_ascii_lowercase()) {
            return Err(bad(&format!("“{k}” is given twice.")));
        }
    }
    Ok(())
}

/// Everything about a server the user asked for, checked before it is shown as a plan or run.
pub fn check_server(server: &NewMcpServer) -> AppResult<()> {
    check_name(&server.name)?;
    match &server.transport {
        McpTransport::Stdio { command, args, env } => {
            check_command(command, args)?;
            check_pairs(env, false)
        }
        McpTransport::Remote { url, headers } => {
            check_url(url)?;
            check_pairs(headers, true)
        }
    }
}

/// The flags of `needed` that an `mcp add --help` text doesn't mention.
pub fn missing_flags<'a>(help: &str, needed: &[&'a str]) -> Vec<&'a str> {
    needed
        .iter()
        .filter(|f| {
            !help
                .split(|c: char| c.is_whitespace() || c == ',' || c == '=')
                .any(|w| w == **f)
        })
        .copied()
        .collect()
}

/// What giving one tool a server the user asked for will do. Nothing is run.
pub fn plan_for_server(tool: CodingTool, server: &NewMcpServer) -> AppResult<Vec<PlanStep>> {
    check_server(server)?;
    let name = server.name.trim();
    let config = tool
        .config_path()
        .map(|p| p.display().to_string())
        .unwrap_or_else(|| "the tool's own configuration".to_string());
    let secret_note = if server.secrets.iter().any(|s| !s.is_empty()) {
        " Secret values are hidden here; the tool keeps them in that file as plain text, as it does its own."
    } else {
        ""
    };
    Ok(vec![
        step(
            format!("Tell {} about “{name}”, with its own command", tool.label()),
            mask(&tool.add_command(name, &server.transport), &server.secrets),
            false,
        ),
        step(
            format!(
                "{} writes the server into its configuration.{secret_note}",
                tool.label()
            ),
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
    let looks_like_server = |body: &serde_json::Value| {
        body.is_object()
            && (body.get("command").is_some()
                || body.get("url").is_some()
                || body.get("type").is_some())
    };
    let entries: Vec<(&String, &serde_json::Value)> = match tool {
        CodingTool::ClaudeCode => json
            .get("mcpServers")
            .and_then(|m| m.as_object())
            .map(|m| m.iter().collect())
            .unwrap_or_default(),
        // OpenCode 2.2's own `mcp add` writes `mcp.servers.<name>`; configs written for 1.x (and
        // by hand, from its documentation) keep them straight under `mcp.<name>`. Both are read,
        // so a user's own servers are listed -- and counted when a name is checked for clashes.
        CodingTool::OpenCode => {
            let Some(mcp) = json.get("mcp").and_then(|m| m.as_object()) else {
                return Vec::new();
            };
            let nested = mcp
                .get("servers")
                .and_then(|s| s.as_object())
                .into_iter()
                .flat_map(|s| s.iter());
            let flat = mcp
                .iter()
                .filter(|(k, v)| k.as_str() != "servers" && looks_like_server(v));
            nested.chain(flat).collect()
        }
    };
    let mut out: Vec<McpServer> = entries
        .into_iter()
        .filter(|(_, body)| body.is_object())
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
    // The same name in both OpenCode shapes is one server as far as anyone can tell.
    out.dedup_by(|a, b| a.name == b.name);
    out
}

/// JSON with comments (`//`, `/* */`) and trailing commas made into plain JSON, for reading
/// OpenCode's `opencode.jsonc` -- and an `opencode.json` someone commented anyway. Strings are
/// left exactly alone, so a URL's `//` or a `,]` inside a value survives.
pub fn strip_jsonc(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut i = 0;
    let mut in_string = false;
    while i < chars.len() {
        let c = chars[i];
        if in_string {
            out.push(c);
            if c == '\\' {
                if let Some(&next) = chars.get(i + 1) {
                    out.push(next);
                    i += 1;
                }
            } else if c == '"' {
                in_string = false;
            }
            i += 1;
            continue;
        }
        match (c, chars.get(i + 1)) {
            ('"', _) => {
                in_string = true;
                out.push(c);
                i += 1;
            }
            ('/', Some('/')) => {
                while i < chars.len() && chars[i] != '\n' {
                    i += 1;
                }
            }
            ('/', Some('*')) => {
                i += 2;
                while i < chars.len() && !(chars[i] == '*' && chars.get(i + 1) == Some(&'/')) {
                    i += 1;
                }
                i += 2;
                out.push(' ');
            }
            _ => {
                out.push(c);
                i += 1;
            }
        }
    }
    // Trailing commas, now that no comment can sit between one and its bracket.
    let chars: Vec<char> = out.chars().collect();
    let mut clean = String::with_capacity(out.len());
    let mut in_string = false;
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if in_string {
            clean.push(c);
            if c == '\\' {
                if let Some(&next) = chars.get(i + 1) {
                    clean.push(next);
                    i += 1;
                }
            } else if c == '"' {
                in_string = false;
            }
        } else if c == '"' {
            in_string = true;
            clean.push(c);
        } else if c == ',' {
            let next = chars[i + 1..].iter().find(|ch| !ch.is_whitespace());
            if !matches!(next, Some('}') | Some(']')) {
                clean.push(c);
            }
        } else {
            clean.push(c);
        }
        i += 1;
    }
    clean
}

/// Reads one configuration file, comments and trailing commas allowed. `None` for a file that
/// isn't there or doesn't parse: the list is a convenience, never a reason to fail.
pub fn read_config(text: &str) -> Option<serde_json::Value> {
    serde_json::from_str(text)
        .ok()
        .or_else(|| serde_json::from_str(&strip_jsonc(text)).ok())
}

fn servers_of(tool: CodingTool) -> Vec<McpServer> {
    let mut all: Vec<McpServer> = tool
        .config_paths()
        .iter()
        .filter_map(|p| std::fs::read_to_string(p).ok())
        .filter_map(|text| read_config(&text))
        .flat_map(|json| servers_in(&json, tool))
        .collect();
    all.sort_by(|a, b| a.name.cmp(&b.name));
    all.dedup_by(|a, b| a.name == b.name);
    all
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
    // A program that fails still prints something -- a broken Claude Code install prints its
    // error -- so the exit status decides whether this is a version at all.
    if !out.status.success() {
        return None;
    }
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

async fn tool_status(
    tool: CodingTool,
    configured: &str,
    npm: Option<&str>,
    direct: bool,
) -> ToolStatus {
    let found = tool.locate(configured);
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
            _ if direct => step(
                format!(
                    "Download {} from its maker, check the download, and install it for your user",
                    tool.label()
                ),
                crate::native::source(tool),
                false,
            ),
            Some(n) => step(
                format!("Install {} for your user, with npm", tool.label()),
                format!("{n} {}", tool.install_args()),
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
        let exe = self_command()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|_| "gitpilot".into());
        plan.push(step(
            format!("Offer GitPilot to {} as an MCP server", tool.label()),
            tool.add_command(
                MCP_SERVER_NAME,
                &NewMcpServer::stdio(MCP_SERVER_NAME, &exe, &["mcp"]).transport,
            ),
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
        install_with: if direct {
            crate::native::source(tool).to_string()
        } else {
            format!("npm {}", tool.install_args())
        },
        docs: tool.docs().to_string(),
        config: config.map(|p| p.display().to_string()),
        config_exists,
        servers,
        has_gitpilot,
        can_remove: tool.can_remove(),
        plan,
    }
}

/// Both tools, their versions, the MCP servers each already knows about, and what setting
/// them up would do. Reads only.
pub async fn status(claude_path: &str, opencode_path: &str) -> AppResult<ExtendStatus> {
    let npm = which::which(npm_bin())
        .ok()
        .map(|p| p.display().to_string());
    let direct = crate::native::available();
    let node_hint = if npm.is_none() && !direct {
        node_hint()
    } else {
        None
    };
    Ok(ExtendStatus {
        tools: vec![
            tool_status(CodingTool::ClaudeCode, claude_path, npm.as_deref(), direct).await,
            tool_status(CodingTool::OpenCode, opencode_path, npm.as_deref(), direct).await,
        ],
        direct,
        npm,
        mcp_tools: MCP_TOOLS
            .iter()
            .map(|(name, what)| step(*what, format!("{MCP_SERVER_NAME}.{name}"), false))
            .collect(),
        server_name: MCP_SERVER_NAME.to_string(),
        windows: cfg!(windows),
        node_hint,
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
        let server = NewMcpServer::stdio(
            "files",
            "npx",
            &["-y", "@modelcontextprotocol/server-filesystem"],
        );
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
        let bad = NewMcpServer::stdio("two words", "npx", &[]);
        assert!(plan_for_server(CodingTool::ClaudeCode, &bad).is_err());
    }

    fn kv(key: &str, value: &str) -> KeyValue {
        KeyValue {
            key: key.into(),
            value: value.into(),
        }
    }

    fn remote(url: &str, headers: Vec<KeyValue>) -> NewMcpServer {
        NewMcpServer {
            name: "docs".into(),
            transport: McpTransport::Remote {
                url: url.into(),
                headers,
            },
            secrets: Vec::new(),
        }
    }

    #[test]
    fn a_remote_address_is_https_or_this_computer() {
        assert!(check_url("https://mcp.context7.com/mcp").is_ok());
        assert!(check_url("http://localhost:3000/mcp").is_ok());
        assert!(check_url("http://127.0.0.1:8080/mcp").is_ok());
        assert!(check_url("http://[::1]:8080/mcp").is_ok());
        assert!(check_url("http://example.com/mcp").is_err());
        assert!(check_url("http://localhost.example.com/mcp").is_err());
        assert!(check_url("ftp://example.com").is_err());
        assert!(check_url("file:///etc/passwd").is_err());
        assert!(check_url("not a url").is_err());
        assert!(check_url("").is_err());
        // A password in the address would be shown everywhere; it belongs in a secret header.
        assert!(check_url("https://user:pw@example.com/mcp").is_err());
    }

    #[test]
    fn variables_and_headers_are_checked_before_anything_is_shown() {
        let env = |pairs: Vec<KeyValue>| NewMcpServer {
            name: "x".into(),
            transport: McpTransport::Stdio {
                command: "npx".into(),
                args: vec![],
                env: pairs,
            },
            secrets: vec![],
        };
        assert!(check_server(&env(vec![kv("API_KEY", "a=b c")])).is_ok());
        assert!(check_server(&env(vec![kv("1BAD", "x")])).is_err());
        assert!(check_server(&env(vec![kv("HAS SPACE", "x")])).is_err());
        assert!(check_server(&env(vec![kv("K", "line\nbreak")])).is_err());
        assert!(check_server(&env(vec![kv("K", "1"), kv("K", "2")])).is_err());
        assert!(check_server(&remote(
            "https://a.example",
            vec![kv("Authorization", "Bearer x")]
        ))
        .is_ok());
        assert!(check_server(&remote("https://a.example", vec![kv("Bad:Header", "x")])).is_err());
        assert!(check_server(&remote(
            "https://a.example",
            vec![kv("X-K", "a\r\nInjected: 1")]
        ))
        .is_err());
    }

    /// Both shapes were run against Claude Code 2.1.325 and OpenCode 2.5.0 in a throwaway home
    /// (2026-12-17) and read back from the files they wrote.
    #[test]
    fn remote_servers_and_environment_reach_both_tools_as_they_accept_them() {
        let local = McpTransport::Stdio {
            command: "npx".into(),
            args: vec!["-y".into(), "pkg".into()],
            env: vec![kv("A", "1"), kv("B", "two words")],
        };
        let claude = CodingTool::ClaudeCode.add_args("loc", &local);
        let json: serde_json::Value = serde_json::from_str(&claude[3]).unwrap();
        assert_eq!(json["type"], "stdio");
        assert_eq!(json["env"]["B"], "two words");
        let opencode = CodingTool::OpenCode.add_args("loc", &local);
        assert_eq!(
            opencode,
            [
                "mcp",
                "add",
                "loc",
                "--global",
                "--env",
                "A=1",
                "--env",
                "B=two words",
                "--",
                "npx",
                "-y",
                "pkg"
            ]
        );

        let far = McpTransport::Remote {
            url: "https://example.com/mcp".into(),
            headers: vec![kv("Authorization", "Bearer x")],
        };
        let claude = CodingTool::ClaudeCode.add_args("rem", &far);
        let json: serde_json::Value = serde_json::from_str(&claude[3]).unwrap();
        assert_eq!(json["type"], "http");
        assert_eq!(json["url"], "https://example.com/mcp");
        assert_eq!(json["headers"]["Authorization"], "Bearer x");
        assert!(json.get("command").is_none());
        assert_eq!(
            CodingTool::OpenCode.add_args("rem", &far),
            [
                "mcp",
                "add",
                "rem",
                "--global",
                "--url",
                "https://example.com/mcp",
                "--header",
                "Authorization=Bearer x"
            ]
        );
        // No environment: Claude Code's JSON has no empty `env` either.
        let plain = NewMcpServer::stdio("p", "npx", &["x"]);
        let claude = CodingTool::ClaudeCode.add_args("p", &plain.transport);
        assert!(!claude[3].contains("env"));
    }

    #[test]
    fn secrets_are_masked_in_the_plan_wherever_they_appear() {
        let server = NewMcpServer {
            name: "brave".into(),
            transport: McpTransport::Stdio {
                command: "npx".into(),
                args: vec!["--key".into(), "sk-\"quoted\"-1234".into()],
                env: vec![kv("BRAVE_API_KEY", "sk-\"quoted\"-1234")],
            },
            secrets: vec!["sk-\"quoted\"-1234".into()],
        };
        for tool in [CodingTool::ClaudeCode, CodingTool::OpenCode] {
            let plan = plan_for_server(tool, &server).unwrap();
            let all = format!("{plan:?}");
            assert!(!all.contains("quoted"), "{tool:?}: {all}");
            assert!(plan[0].where_.contains(MASK));
            assert!(plan[1].what.contains("hidden"));
        }
        let report = InstallReport {
            what: "x".into(),
            ran: "claude mcp add-json brave {\"env\":{\"K\":\"sk-\\\"quoted\\\"-1234\"}}".into(),
            ok: false,
            output: "error: bad key sk-\"quoted\"-1234".into(),
            advice: None,
        }
        .masked(&server.secrets);
        assert!(!report.ran.contains("quoted"), "{}", report.ran);
        assert!(!report.output.contains("quoted"));
        // Nothing to hide, nothing changed.
        assert_eq!(mask("npx -y pkg", &[]), "npx -y pkg");
        assert_eq!(mask("npx -y pkg", &[String::new()]), "npx -y pkg");
    }

    #[test]
    fn an_older_opencode_without_the_flags_is_noticed() {
        let new =
            "FLAGS\n  --url string  URL\n  --header key=value  H\n  --env key=value  E\n  --global";
        let old = "FLAGS\n  --global  Write to the global config";
        assert!(missing_flags(new, &["--env", "--url", "--header"]).is_empty());
        assert_eq!(missing_flags(old, &["--env"]), vec!["--env"]);
        assert_eq!(
            missing_flags(old, &["--url", "--header"]),
            vec!["--url", "--header"]
        );
        // `--environment` is not `--env`.
        assert_eq!(missing_flags("--environment", &["--env"]), vec!["--env"]);
        assert_eq!(
            CodingTool::OpenCode.flags_needed(&remote("https://a.example", vec![]).transport),
            vec!["--url"]
        );
        assert!(CodingTool::ClaudeCode
            .flags_needed(&remote("https://a.example", vec![]).transport)
            .is_empty());
    }

    #[test]
    fn a_commented_opencode_config_still_lists_its_servers() {
        let jsonc = r#"{
          // My servers
          "$schema": "https://opencode.ai/config.json", /* a URL is not a comment */
          "mcp": {
            "context7": { "type": "remote", "url": "https://mcp.context7.com/mcp", },
            "files": {
              "type": "local",
              "command": ["npx", "-y", "fs", "C:\\Users\\me // not a comment"], // trailing
            },
          },
        }"#;
        assert!(serde_json::from_str::<serde_json::Value>(jsonc).is_err());
        let json = read_config(jsonc).unwrap();
        assert_eq!(json["$schema"], "https://opencode.ai/config.json");
        let found = servers_in(&json, CodingTool::OpenCode);
        assert_eq!(
            found.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(),
            vec!["context7", "files"]
        );
        assert!(found[1].command.ends_with("C:\\Users\\me // not a comment"));
        // Strings that merely look like the things being stripped are left alone.
        assert_eq!(
            strip_jsonc(r#"{"a":"x,]","b":"/* no */"}"#),
            r#"{"a":"x,]","b":"/* no */"}"#
        );
        assert!(read_config("not json at all").is_none());
    }

    #[test]
    fn opencode_is_read_from_both_of_its_file_names() {
        let names: Vec<String> = CodingTool::OpenCode
            .config_candidates()
            .iter()
            .map(|p| p.join("/"))
            .collect();
        assert_eq!(
            names,
            [
                ".config/opencode/opencode.json",
                ".config/opencode/opencode.jsonc"
            ]
        );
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

    /// The shape OpenCode 1.x used and its documentation still shows, found in a real config.
    #[test]
    fn opencode_servers_kept_straight_under_mcp_are_listed_too() {
        let json: serde_json::Value = serde_json::from_str(
            r#"{"mcp":{"context7":{"type":"remote","url":"https://mcp.example/mcp"},
                      "play":{"type":"local","command":["npx","@playwright/mcp"],"enabled":true},
                      "servers":{"play":{"type":"local","command":["npx","@playwright/mcp"]},
                                 "files":{"type":"local","command":["npx","fs"]}}}}"#,
        )
        .unwrap();
        let found = servers_in(&json, CodingTool::OpenCode);
        assert_eq!(
            found.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(),
            vec!["context7", "files", "play"]
        );
        assert_eq!(found[0].kind, "remote");
        assert_eq!(found[0].command, "https://mcp.example/mcp");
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
    /// When it failed in a way GitPilot recognises: what to do about it, in a sentence.
    pub advice: Option<String>,
}

/// What to do about a failure, from the words the program used. Only for failures GitPilot can
/// name with confidence; anything else gets no advice rather than a guess.
pub fn advice_for(ok: bool, output: &str) -> Option<String> {
    if ok {
        return None;
    }
    let o = output.to_lowercase();
    let has = |needles: &[&str]| needles.iter().any(|n| o.contains(n));
    let advice = if has(&["eacces", "permission denied", "eperm"]) {
        "npm isn't allowed to write to its global folder. Point it at one in your home folder: run \
         `npm config set prefix ~/.npm-global`, add `~/.npm-global/bin` to your PATH, then try again."
    } else if has(&[
        "enotfound",
        "eai_again",
        "etimedout",
        "econnreset",
        "econnrefused",
        "network",
        "unable to get local issuer",
    ]) {
        "The download couldn't reach the internet. Check your connection (or proxy), then try again."
    } else if has(&["enospc", "no space left"]) {
        "The disk is full. Free some space, then try again."
    } else if has(&["no package found matching"]) {
        "winget couldn't find Node.js. Install it from nodejs.org, then press Set it up for me again."
    } else if has(&["still running after"]) {
        "It may still finish on its own. Wait a minute, then press the button again: steps already done are skipped."
    } else if has(&[
        "isn't on path yet",
        "open a new terminal",
        "restart gitpilot",
    ]) {
        "Restart GitPilot so it sees the new program, then press the button again."
    } else if has(&["engine", "unsupported engine", "requires node"]) {
        "Your Node.js is too old for this tool. Install the current LTS version of Node.js, then try again."
    } else {
        return None;
    };
    Some(advice.to_string())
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

pub(crate) fn report(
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
        advice: advice_for(ok, &output),
        output,
    }
}

impl InstallReport {
    /// The same report with the server's secret values masked in what ran and what came back.
    pub fn masked(mut self, secrets: &[String]) -> Self {
        self.ran = mask(&self.ran, secrets);
        self.output = mask(&self.output, secrets);
        self
    }
}

/// How a coding tool gets installed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum InstallMethod {
    /// `npm install -g`, bringing Node.js with winget first on Windows.
    Npm,
    /// The maker's own build, downloaded and checked by GitPilot: no Node.js (Linux).
    Direct,
}

/// Direct where GitPilot can do that, npm elsewhere.
pub fn default_method() -> InstallMethod {
    if crate::native::available() {
        InstallMethod::Direct
    } else {
        InstallMethod::Npm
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
pub async fn install(
    tool: CodingTool,
    method: InstallMethod,
    phase: impl Fn(String),
) -> AppResult<Vec<InstallReport>> {
    if method == InstallMethod::Direct {
        return crate::native::install(tool, phase).await;
    }
    let mut steps = Vec::new();
    let npm = match find_npm() {
        Some(p) => p,
        None => {
            phase("Installing Node.js with winget…".to_string());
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
                        output: "Node.js was installed but npm isn't where GitPilot expected it.".into(),
                        advice: Some("Restart GitPilot so it sees the new program, then press the button again.".into()),
                    });
                    return Ok(steps);
                }
            }
        }
    };

    // npm 12 no longer runs a package's install scripts during `install -g` unless that package
    // is named in `--allow-scripts`, and Claude Code's postinstall is what puts its real program
    // in place: without it the install "succeeds" and leaves a `claude` that only prints an
    // error. Only the package being installed is named, never its dependencies. Older npm reads
    // the flag as an unknown setting, warns, and runs scripts as it always has.
    let allow = tool.allow_scripts();
    let args = ["install", "-g", tool.package(), allow.as_str()];
    phase(format!(
        "Downloading and installing {} with npm… this usually takes a minute or two.",
        tool.label()
    ));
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

    phase(format!("Checking {} runs…", tool.label()));
    // Prove it: a package manager that says it worked and a tool that doesn't run are two
    // different things, and the second is the one the user would meet later. The copy npm just
    // installed is the one asked, not whichever is first on PATH.
    let installed = match npm_global_bin(&npm).await {
        Some(dir) => {
            let name = if cfg!(windows) {
                format!("{}.cmd", tool.bin())
            } else {
                tool.bin().to_string()
            };
            Some(dir.join(name)).filter(|p| p.is_file())
        }
        None => None,
    };
    let found = installed.or_else(|| cli::locate("", tool.bin(), tool_known(tool)).map(|(p, _)| p));
    steps.push(match found {
        Some(path) => {
            let version = version_of(&path.display().to_string()).await;
            InstallReport {
                what: format!("Check {} runs", tool.label()),
                ran: format!("{} --version", path.display()),
                ok: version.is_some(),
                advice: None,
                output: version.unwrap_or_else(|| {
                    format!(
                        "{} is installed but didn't answer. Run the command above in a terminal to see why, or follow its own instructions.",
                        tool.label()
                    )
                }),
            }
        }
        None => InstallReport {
            what: format!("Check {} runs", tool.label()),
            ran: String::new(),
            ok: false,
            advice: Some("Restart GitPilot so it sees the new program, then press the button again.".into()),
            output: format!(
                "npm said it installed {}, but it isn't on PATH yet. Open a new terminal, or restart GitPilot, and it should be there.",
                tool.label()
            ),
        },
    });
    Ok(steps)
}

/// Where `npm install -g` puts commands: `<prefix>/bin` on Unix, the prefix itself on Windows.
async fn npm_global_bin(npm: &PathBuf) -> Option<PathBuf> {
    let (ok, out) = run(npm, &["prefix", "-g"], Duration::from_secs(30)).await;
    let prefix = out
        .lines()
        .last()
        .map(str::trim)
        .filter(|l| ok && !l.is_empty())?;
    let prefix = PathBuf::from(prefix);
    Some(if cfg!(windows) {
        prefix
    } else {
        prefix.join("bin")
    })
}

/// Where a tool's executable is, including the places npm puts one it has just installed.
fn tool_bin(tool: CodingTool, configured: &str) -> AppResult<PathBuf> {
    tool.locate(configured)
        .or_else(|| cli::locate("", tool.bin(), tool_known(tool)))
        .map(|(p, _)| behind_shim(tool, p))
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

/// The program an npm `.cmd` shim starts, when it is there to start directly.
///
/// On Windows npm puts `claude.cmd` on PATH, and a `.cmd` is a batch file: its arguments are
/// re-read by `cmd.exe`, which is the one place a JSON argument's quotes can be mangled. Both
/// packages ship a real executable (`bin/claude.exe`, `bin/opencode.exe`) beside the shim, under
/// `node_modules`, so that is what gets run. Anything else -- a native install, a path from
/// Settings, a layout this doesn't recognise -- is used as found.
fn behind_shim(tool: CodingTool, found: PathBuf) -> PathBuf {
    let is_cmd = found
        .extension()
        .is_some_and(|e| e.eq_ignore_ascii_case("cmd"));
    let Some(dir) = found.parent().filter(|_| is_cmd) else {
        return found;
    };
    let mut real = dir.join("node_modules");
    for part in tool.package_name().split('/') {
        real = real.join(part);
    }
    let real = real.join("bin").join(format!("{}.exe", tool.bin()));
    if real.is_file() {
        real
    } else {
        found
    }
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
    check_server(server)?;
    let bin = tool_bin(tool, configured)?;
    let name = server.name.trim().to_string();
    // OpenCode's `mcp add` quietly replaces a server of the same name, and that server is the
    // user's own work. Refused here for both tools, so neither depends on the other's manners.
    if servers_of(tool).iter().any(|s| s.name == name) {
        return Err(AppError::new(
            ErrorKind::AlreadyExists,
            format!(
                "{} already has a server called “{name}”. Pick another name, or take that one out first.",
                tool.label()
            ),
        ));
    }
    // An older OpenCode has no `--env`, `--url` or `--header` and would stop on the unknown flag
    // -- or worse, read it as part of the command. Asked first, and said in words, rather than
    // GitPilot writing the entry into its file instead.
    let needed = tool.flags_needed(&server.transport);
    if !needed.is_empty() {
        let (_, help) = run(&bin, &["mcp", "add", "--help"], REGISTER_TIMEOUT).await;
        let missing = missing_flags(&help, &needed);
        if !missing.is_empty() {
            return Err(AppError::new(
                ErrorKind::InvalidInput,
                format!(
                    "This {} has no {} for “mcp add”, so it can't be given this server from GitPilot. Update {} and try again.",
                    tool.label(),
                    missing.join(" or "),
                    tool.label()
                ),
            )
            .with_detail(format!("{} mcp add --help:\n{}", bin.display(), tail(&help, 20))));
        }
    }
    let args = tool.add_args(&name, &server.transport);
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let (ok, output) = run(&bin, &refs, REGISTER_TIMEOUT).await;
    Ok(report(
        &format!("Tell {} about “{name}”", tool.label()),
        &bin,
        &refs,
        ok,
        output,
    )
    .masked(&server.secrets))
}

/// Takes one MCP server back out, again through the tool's own command.
pub async fn mcp_remove(
    tool: CodingTool,
    name: &str,
    configured: &str,
) -> AppResult<InstallReport> {
    check_name(name)?;
    let name = name.trim().to_string();
    if !tool.can_remove() {
        let file = tool
            .config_path()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| "its configuration file".into());
        return Err(AppError::new(
            ErrorKind::InvalidInput,
            format!(
                "{} has no command for taking a server out, and GitPilot doesn't edit {}'s own file. Remove “{name}” there yourself.",
                tool.label(),
                tool.label()
            ),
        )
        .with_detail(format!(
            "{file}: the “{name}” entry under “mcp” (or under “mcp” → “servers”)"
        )));
    }
    let bin = tool_bin(tool, configured)?;
    let args: Vec<String> = vec![
        "mcp".into(),
        "remove".into(),
        name.clone(),
        "--scope".into(),
        "user".into(),
    ];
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

/// The program an MCP client should start to reach GitPilot.
///
/// An AppImage runs from a mount that disappears when the app closes, so `current_exe` would
/// register a path that is gone by the time an agent asks for it; the AppImage's own file, which
/// the runtime names in `APPIMAGE`, is the one that stays.
pub fn self_command() -> AppResult<PathBuf> {
    if let Some(image) = std::env::var_os("APPIMAGE").map(PathBuf::from) {
        if image.is_file() {
            return Ok(image);
        }
    }
    std::env::current_exe().map_err(|e| {
        AppError::new(
            ErrorKind::PathNotFound,
            "GitPilot can't work out where it is installed.",
        )
        .with_detail(e.to_string())
    })
}

/// Registers GitPilot itself with a tool: `<this program> mcp`, which answers over stdio.
pub async fn register_self(tool: CodingTool, configured: &str) -> AppResult<InstallReport> {
    let exe = self_command()?;
    let exe = exe.display().to_string();
    mcp_add(
        tool,
        &NewMcpServer::stdio(MCP_SERVER_NAME, &exe, &["mcp"]),
        configured,
    )
    .await
}

/// A tool's own configuration file, for opening in the user's editor. The path comes from the
/// tool, never from the frontend, and only an existing file is returned: GitPilot doesn't create
/// another program's configuration, even an empty one.
pub fn config_file(tool: CodingTool) -> AppResult<PathBuf> {
    tool.config_path().filter(|p| p.is_file()).ok_or_else(|| {
        AppError::new(
            ErrorKind::PathNotFound,
            format!("{} has no configuration file yet.", tool.label()),
        )
    })
}

/// How long the self-check waits for GitPilot to answer before calling it a failure.
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);

/// Starts GitPilot the way a coding tool will (`<this program> mcp`, the same path
/// [`register_self`] registers), asks it an agent's first question, and says what came back.
///
/// "Added" only means the tool wrote it down. This is the step that shows it answers.
pub async fn check_self() -> AppResult<InstallReport> {
    use tokio::io::AsyncWriteExt;

    let exe = self_command()?;
    let ran = format!("{} mcp", exe.display());
    let what = "Check that GitPilot answers a coding agent";
    let mut cmd = Command::new(&exe);
    cmd.arg("mcp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW

    let questions = [
        serde_json::json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
            "protocolVersion": "2025-06-18", "capabilities": {},
            "clientInfo": { "name": "gitpilot-self-check", "version": env!("CARGO_PKG_VERSION") } } }),
        serde_json::json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }),
        serde_json::json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call",
            "params": { "name": "list_repositories", "arguments": {} } }),
    ]
    .iter()
    .map(|q| format!("{q}\n"))
    .collect::<String>();

    let job = async {
        let mut child = cmd.spawn()?;
        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(questions.as_bytes()).await?;
            // Closing stdin is how the server knows the conversation is over.
        }
        child.wait_with_output().await
    };
    let (ok, output) = match tokio::time::timeout(CHECK_TIMEOUT, job).await {
        Err(_) => (
            false,
            "GitPilot didn't answer within 30 seconds.".to_string(),
        ),
        Ok(Err(e)) => (false, format!("Couldn't start it: {e}")),
        Ok(Ok(out)) => match read_check(&String::from_utf8_lossy(&out.stdout)) {
            Ok(0) => (
                true,
                "It answered. It doesn't know any repositories yet: add one in GitPilot and your agent will see it."
                    .to_string(),
            ),
            Ok(1) => (true, "It answered, and can see your 1 repository.".to_string()),
            Ok(n) => (true, format!("It answered, and can see your {n} repositories.")),
            Err(why) => {
                let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
                (false, tail(&[why, stderr].join("\n"), 14))
            }
        },
    };
    Ok(InstallReport {
        what: what.to_string(),
        ran,
        ok,
        advice: (!ok).then(|| {
            "Restart GitPilot and press Check again. If it still fails, Show what ran has GitPilot's own error.".to_string()
        }),
        output,
    })
}

/// The number of repositories in the server's answer to the self-check's `list_repositories`.
pub fn read_check(stdout: &str) -> Result<usize, String> {
    let reply = stdout
        .lines()
        .filter_map(|l| serde_json::from_str::<serde_json::Value>(l).ok())
        .find(|v| v.get("id") == Some(&serde_json::json!(2)))
        .ok_or_else(|| "GitPilot started but never answered the question.".to_string())?;
    if let Some(e) = reply.get("error") {
        return Err(format!("GitPilot answered with an error: {e}"));
    }
    let result = &reply["result"];
    let text = result["content"][0]["text"].as_str().unwrap_or_default();
    if result["isError"].as_bool() == Some(true) {
        return Err(format!("GitPilot couldn't list the repositories: {text}"));
    }
    serde_json::from_str::<Vec<serde_json::Value>>(text)
        .map(|list| list.len())
        .map_err(|_| "GitPilot's answer wasn't a list of repositories.".to_string())
}

#[cfg(test)]
mod doing_tests {
    #[test]
    fn a_failure_it_recognises_says_what_to_do_next() {
        let eacces =
            "npm error code EACCES\nnpm error syscall mkdir\nnpm error path /usr/lib/node_modules";
        assert!(advice_for(false, eacces)
            .unwrap()
            .contains("npm config set prefix"));
        assert!(advice_for(
            false,
            "npm error code ENOTFOUND\nnpm error network request failed"
        )
        .unwrap()
        .contains("internet"));
        assert!(
            advice_for(false, "No package found matching input criteria.")
                .unwrap()
                .contains("nodejs.org")
        );
        assert!(advice_for(false, "npm error code ENOSPC")
            .unwrap()
            .contains("disk is full"));
        // A success never gets advice, whatever it printed on the way.
        assert_eq!(advice_for(true, "npm warn EACCES retrying"), None);
        // Something it doesn't recognise gets none, rather than a guess.
        assert_eq!(advice_for(false, "segmentation fault"), None);
    }

    #[test]
    fn node_is_offered_with_the_distributions_own_package_manager() {
        let cachy = "NAME=\"CachyOS Linux\"\nID=cachyos\nID_LIKE=arch\n";
        assert_eq!(
            node_hint_for(cachy),
            Some(NodeHint {
                distro: "CachyOS Linux".into(),
                command: "sudo pacman -S --needed nodejs npm".into()
            })
        );
        let pop = "NAME=\"Pop!_OS\"\nID=pop\nID_LIKE=\"ubuntu debian\"\n";
        assert_eq!(
            node_hint_for(pop).unwrap().command,
            "sudo apt install nodejs npm"
        );
        let rocky = "NAME=\"Rocky Linux\"\nID=\"rocky\"\nID_LIKE=\"rhel centos fedora\"\n";
        assert_eq!(
            node_hint_for(rocky).unwrap().command,
            "sudo dnf install nodejs npm"
        );
        let tw =
            "NAME=\"openSUSE Tumbleweed\"\nID=\"opensuse-tumbleweed\"\nID_LIKE=\"opensuse suse\"\n";
        assert_eq!(
            node_hint_for(tw).unwrap().command,
            "sudo zypper install nodejs npm"
        );
        // Unknown: no guess. NixOS has no `install` for this, and a wrong command is worse than none.
        assert_eq!(node_hint_for("NAME=NixOS\nID=nixos\n"), None);
        assert_eq!(node_hint_for(""), None);
    }

    #[test]
    fn the_self_check_reads_the_answer_to_its_own_question() {
        let ok = concat!(
            r#"{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-06-18"}}"#,
            "\n",
            r#"{"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"[{\"id\":1},{\"id\":2}]"}]}}"#,
            "\n"
        );
        assert_eq!(read_check(ok), Ok(2));
        let refused = r#"{"jsonrpc":"2.0","id":2,"result":{"isError":true,"content":[{"type":"text","text":"no registry"}]}}"#;
        assert!(read_check(refused).unwrap_err().contains("no registry"));
        assert!(read_check("").is_err());
        assert!(read_check("not json\n").is_err());
    }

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

    /// The argument vectors, word for word, as they were run against Claude Code 2.1.333 and
    /// OpenCode 2.2.5 in a throwaway home directory before 0.8.5 shipped.
    #[test]
    fn the_add_commands_are_the_shapes_the_real_tools_accept() {
        let transport = NewMcpServer::stdio("files", "npx", &["-y", "a b\"c"]).transport;
        let claude = CodingTool::ClaudeCode.add_args("files", &transport);
        assert_eq!(claude[..3], ["mcp", "add-json", "files"]);
        assert_eq!(claude[4..], ["--scope", "user"]);
        let json: serde_json::Value = serde_json::from_str(&claude[3]).unwrap();
        assert_eq!(json["type"], "stdio");
        assert_eq!(json["command"], "npx");
        assert_eq!(
            json["args"][1], "a b\"c",
            "an awkward argument survives intact"
        );

        let opencode = CodingTool::OpenCode.add_args("files", &transport);
        assert_eq!(
            opencode,
            ["mcp", "add", "files", "--global", "--", "npx", "-y", "a b\"c"]
        );
    }

    #[tokio::test]
    async fn a_bad_name_is_refused_before_anything_runs() {
        let server = NewMcpServer::stdio("two words", "npx", &[]);
        for tool in [CodingTool::ClaudeCode, CodingTool::OpenCode] {
            let e = mcp_add(tool, &server, "/definitely/not/here")
                .await
                .unwrap_err();
            assert_eq!(e.kind, ErrorKind::InvalidInput);
        }
        let e = mcp_remove(CodingTool::ClaudeCode, "semi;colon", "")
            .await
            .unwrap_err();
        assert_eq!(e.kind, ErrorKind::InvalidInput);
    }

    #[tokio::test]
    async fn opencode_removal_says_where_to_do_it_instead_of_editing_the_file() {
        assert!(!CodingTool::OpenCode.can_remove());
        assert!(CodingTool::ClaudeCode.can_remove());
        // A configured path that doesn't exist: had it got as far as running anything, this
        // would be "isn't installed". It doesn't get that far.
        let e = mcp_remove(CodingTool::OpenCode, "files", "/definitely/not/here")
            .await
            .unwrap_err();
        assert_eq!(e.kind, ErrorKind::InvalidInput);
        assert!(e.message.contains("“files”"), "{}", e.message);
        assert!(e.detail.unwrap_or_default().contains("files"));
    }

    #[test]
    fn behind_an_npm_shim_the_real_program_is_run() {
        assert_eq!(
            CodingTool::ClaudeCode.package_name(),
            "@anthropic-ai/claude-code"
        );
        assert_eq!(CodingTool::OpenCode.package_name(), "@opencode/cli");
        // Exactly the package being installed may run its install script: not "all", not a scope.
        assert_eq!(
            CodingTool::ClaudeCode.install_args(),
            "install -g @anthropic-ai/claude-code@latest --allow-scripts=@anthropic-ai/claude-code"
        );

        let npm = tempfile::tempdir().unwrap();
        let shim = npm.path().join("claude.cmd");
        std::fs::write(&shim, "@echo off").unwrap();
        // No package folder: the shim is all there is, so the shim it is.
        assert_eq!(behind_shim(CodingTool::ClaudeCode, shim.clone()), shim);

        let exe = npm
            .path()
            .join("node_modules/@anthropic-ai/claude-code/bin/claude.exe");
        std::fs::create_dir_all(exe.parent().unwrap()).unwrap();
        std::fs::write(&exe, "").unwrap();
        assert_eq!(behind_shim(CodingTool::ClaudeCode, shim), exe);

        // Not a shim: left alone.
        let native = npm.path().join("claude");
        assert_eq!(behind_shim(CodingTool::ClaudeCode, native.clone()), native);
    }

    #[test]
    fn gitpilot_registers_a_program_that_exists() {
        let exe = self_command().unwrap();
        assert!(exe.is_absolute());
    }

    /// The checks run before anything else, so a name the user got wrong never reaches a
    /// command line.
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
