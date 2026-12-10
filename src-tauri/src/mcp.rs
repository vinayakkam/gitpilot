//! `gitpilot mcp`: GitPilot as an MCP server, over stdio, for a coding agent to ask questions.
//!
//! Claude Code or OpenCode starts this program with the single argument `mcp` and talks JSON-RPC
//! to it on stdin and stdout, one message per line. No window opens and nothing listens on a
//! port: the agent's own process is the only way in, and it goes away with the agent.
//!
//! Everything it offers only reads (`extend::MCP_TOOLS` names them, and a test there holds them
//! to it). It reaches repositories the way the app does -- by the id in GitPilot's registry,
//! through `Repo` -- so an agent sees the same answers a person sees, and cannot point git at a
//! folder the user never added. Two things are deliberately left out of this process:
//!
//! - The GitHub token. Nothing here talks to a network, and reading the keychain from a process
//!   an agent started could put an unlock prompt in front of somebody who never asked for one.
//! - Sensitive files. A diff of `.env` or a key is refused, by the same rule the AI features and
//!   the phone use (`ai::is_sensitive`).
//!
//! Protocol: the `initialize` handshake of the 2024-11-05 to 2025-11-25 revisions. Clients built
//! for the 2026 revision probe with `server/discover` first and fall back to `initialize` on any
//! error, which is what an unknown method gets here.

use std::path::PathBuf;

use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

use crate::error::{AppError, AppResult};
use crate::extend::{MCP_SERVER_NAME, MCP_TOOLS};
use crate::git::locate::locate_git;
use crate::git::log::LogQuery;
use crate::git::status::Area;
use crate::git::{Git, Repo};
use crate::state::AppState;

/// Protocol revisions this server speaks; the first is offered when the client asks for one
/// it doesn't know.
const VERSIONS: &[&str] = &["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/// The most text one answer carries. An agent's context is not the place for a 2 MB diff.
const MAX_TEXT: usize = 48 * 1024;

/// The app's identifier, which names its data and config folders (`tauri.conf.json`).
const IDENTIFIER: &str = "in.co.olittechnologies.gitpilot";

/// Runs the server until stdin closes. Returns the process exit code.
pub fn main() -> i32 {
    let rt = match tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
    {
        Ok(rt) => rt,
        Err(e) => {
            eprintln!("gitpilot mcp: couldn't start: {e}");
            return 1;
        }
    };
    rt.block_on(async {
        let state = match open_state() {
            Ok(s) => s,
            Err(e) => {
                eprintln!("gitpilot mcp: {}", e.message);
                return 1;
            }
        };
        match serve(&state).await {
            Ok(()) => 0,
            Err(e) => {
                eprintln!("gitpilot mcp: {e}");
                1
            }
        }
    })
}

/// The same folders Tauri gives the app (`dirs::data_dir()/<identifier>` and the config
/// equivalent), so this process reads the registry and settings the app wrote.
fn open_state() -> AppResult<AppState> {
    let data = dirs::data_dir()
        .ok_or_else(|| AppError::internal("This system has no data folder."))?
        .join(IDENTIFIER);
    let config = dirs::config_dir()
        .ok_or_else(|| AppError::internal("This system has no config folder."))?
        .join(IDENTIFIER);
    AppState::new(data, config)
}

async fn serve(state: &AppState) -> std::io::Result<()> {
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    let mut out = tokio::io::stdout();
    while let Some(line) = lines.next_line().await? {
        if line.trim().is_empty() {
            continue;
        }
        if let Some(reply) = handle_line(state, &line).await {
            // One message per line: serde_json never puts a raw newline inside a string.
            let mut text = reply.to_string();
            text.push('\n');
            out.write_all(text.as_bytes()).await?;
            out.flush().await?;
        }
    }
    Ok(())
}

/// One line in, at most one line out. Notifications get no answer.
pub async fn handle_line(state: &AppState, line: &str) -> Option<Value> {
    let msg: Value = match serde_json::from_str(line) {
        Ok(v) => v,
        Err(_) => return Some(error(Value::Null, -32700, "Parse error")),
    };
    // A batch is not part of the revisions spoken here.
    let Some(obj) = msg.as_object() else {
        return Some(error(Value::Null, -32600, "Invalid request"));
    };
    let id = obj.get("id").cloned();
    let method = obj.get("method").and_then(|m| m.as_str());
    let (Some(id), Some(method)) = (id, method) else {
        // A notification (no id), or a response to something this server never asks.
        return None;
    };
    let params = obj.get("params").cloned().unwrap_or(Value::Null);
    Some(match method {
        "initialize" => ok(id, initialize(&params)),
        "ping" => ok(id, json!({})),
        "tools/list" => ok(id, json!({ "tools": tool_list() })),
        "tools/call" => match call(state, &params).await {
            Ok(text) => ok(id, json!({ "content": [{ "type": "text", "text": text }] })),
            Err(Fault::Unknown(name)) => error(id, -32602, &format!("Unknown tool: {name}")),
            // The agent reads this one and can do better next time, so it is a result.
            Err(Fault::Failed(e)) => ok(
                id,
                json!({ "content": [{ "type": "text", "text": e }], "isError": true }),
            ),
        },
        _ => error(id, -32601, "Method not found"),
    })
}

fn ok(id: Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn error(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

fn initialize(params: &Value) -> Value {
    let asked = params
        .get("protocolVersion")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    let version = VERSIONS
        .iter()
        .find(|v| **v == asked)
        .unwrap_or(&VERSIONS[0]);
    json!({
        "protocolVersion": version,
        "capabilities": { "tools": { "listChanged": false } },
        "serverInfo": { "name": MCP_SERVER_NAME, "version": env!("CARGO_PKG_VERSION") },
        "instructions": "GitPilot answers questions about the Git repositories its user has added to it. Start with list_repositories; every other tool takes a repository by its id or its name. Every tool only reads.",
    })
}

fn repo_param() -> Value {
    json!({
        "type": ["integer", "string"],
        "description": "The repository: its id from list_repositories, or its name.",
    })
}

fn path_param() -> Value {
    json!({ "type": "string", "description": "A file path relative to the repository root." })
}

/// What each tool takes. The names and descriptions come from `MCP_TOOLS`, so the Settings
/// page and the server can't describe different things.
fn tool_list() -> Vec<Value> {
    MCP_TOOLS
        .iter()
        .map(|(name, description)| {
            let (properties, required): (Value, Vec<&str>) = match *name {
                "list_repositories" => (json!({}), vec![]),
                "working_changes" => (json!({ "repo": repo_param() }), vec!["repo"]),
                "file_diff" => (
                    json!({
                        "repo": repo_param(),
                        "path": path_param(),
                        "staged": { "type": "boolean", "description": "The staged change rather than the one in the working tree. Default false." },
                    }),
                    vec!["repo", "path"],
                ),
                "recent_commits" => (
                    json!({
                        "repo": repo_param(),
                        "branch": { "type": "string", "description": "A branch or other ref. Default: the current branch." },
                        "limit": { "type": "integer", "minimum": 1, "maximum": 100, "description": "Default 20." },
                    }),
                    vec!["repo"],
                ),
                "file_timeline" => (
                    json!({
                        "repo": repo_param(),
                        "path": path_param(),
                        "limit": { "type": "integer", "minimum": 1, "maximum": 200, "description": "Default 30." },
                    }),
                    vec!["repo", "path"],
                ),
                "file_credits" => (
                    json!({ "repo": repo_param(), "path": path_param() }),
                    vec!["repo", "path"],
                ),
                _ => (json!({}), vec![]),
            };
            json!({
                "name": name,
                "description": description,
                "inputSchema": { "type": "object", "properties": properties, "required": required },
                "annotations": { "readOnlyHint": true, "openWorldHint": false },
            })
        })
        .collect()
}

enum Fault {
    /// No such tool: a protocol error.
    Unknown(String),
    /// The tool ran and couldn't answer: told to the agent as the result.
    Failed(String),
}

impl From<AppError> for Fault {
    fn from(e: AppError) -> Self {
        Fault::Failed(match e.detail {
            Some(d) => format!("{}\n\n{d}", e.message),
            None => e.message,
        })
    }
}

fn bad(msg: &str) -> Fault {
    Fault::Failed(msg.to_string())
}

/// Git for this process: the user's chosen executable, never anything that could open a
/// credential window, and no GitHub token.
fn git_for(state: &AppState) -> AppResult<Git> {
    let s = state.settings();
    let configured = Some(s.git_path.as_str()).filter(|p| !p.trim().is_empty());
    locate_git(configured)
        .map(|exe| Git::new(exe).non_interactive())
        .ok_or_else(|| {
            AppError::new(
                crate::error::ErrorKind::GitNotFound,
                "Git isn't installed or couldn't be found.",
            )
        })
}

/// A repository by id, or by name (ignoring case), from the registry.
fn resolve(state: &AppState, args: &Value) -> Result<(i64, String, PathBuf), Fault> {
    let records = state.db(crate::db::list)?;
    let wanted = args
        .get("repo")
        .ok_or_else(|| bad("Say which repository: its id or its name."))?;
    let rec = match wanted {
        Value::Number(n) => {
            let id = n.as_i64().ok_or_else(|| bad("A repository id is a whole number."))?;
            records.into_iter().find(|r| r.id == id)
        }
        Value::String(s) => {
            let s = s.trim();
            match s.parse::<i64>() {
                Ok(id) => records.into_iter().find(|r| r.id == id),
                Err(_) => {
                    let mut hits: Vec<_> = records
                        .into_iter()
                        .filter(|r| r.name.eq_ignore_ascii_case(s))
                        .collect();
                    if hits.len() > 1 {
                        return Err(bad(
                            "More than one repository has that name. Use its id from list_repositories.",
                        ));
                    }
                    hits.pop()
                }
            }
        }
        _ => None,
    }
    .ok_or_else(|| bad("GitPilot has no such repository. list_repositories shows the ones it has."))?;
    let path = state.repo_path(rec.id)?;
    Ok((rec.id, rec.name, path))
}

fn text_arg<'a>(args: &'a Value, key: &str) -> Result<&'a str, Fault> {
    args.get(key)
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| Fault::Failed(format!("“{key}” is needed.")))
}

fn limit_arg(args: &Value, default: u32, max: u32) -> u32 {
    args.get("limit")
        .and_then(|v| v.as_u64())
        .map(|n| n.clamp(1, max as u64) as u32)
        .unwrap_or(default)
}

async fn call(state: &AppState, params: &Value) -> Result<String, Fault> {
    let name = params
        .get("name")
        .and_then(|n| n.as_str())
        .unwrap_or_default();
    let empty = json!({});
    let args = params.get("arguments").unwrap_or(&empty);
    if !MCP_TOOLS.iter().any(|(n, _)| *n == name) {
        return Err(Fault::Unknown(name.to_string()));
    }
    let git = git_for(state)?;
    let text = match name {
        "list_repositories" => list_repositories(state, &git).await?,
        "working_changes" => {
            let (id, repo_name, path) = resolve(state, args)?;
            let r = Repo {
                git: &git,
                path: &path,
            };
            let st = r.status().await?;
            pretty(&json!({
                "id": id,
                "name": repo_name,
                "branch": st.branch.head,
                "upstream": st.branch.upstream,
                "ahead": st.branch.ahead,
                "behind": st.branch.behind,
                "detached": st.branch.detached,
                "state": st.state,
                "files": st.files.iter().map(|f| json!({
                    "path": f.path,
                    "from": f.orig_path,
                    "area": f.area,
                    "change": f.change,
                    "conflict": f.conflict,
                })).collect::<Vec<_>>(),
            }))
        }
        "file_diff" => {
            let (_, _, root) = resolve(state, args)?;
            let file = file_arg(args)?;
            let staged = args
                .get("staged")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let r = Repo {
                git: &git,
                path: &root,
            };
            let st = r.status().await?;
            let entry = st
                .files
                .iter()
                .find(|f| {
                    f.path == file
                        && if staged {
                            f.area == Area::Staged
                        } else {
                            f.area != Area::Staged
                        }
                })
                .ok_or_else(|| {
                    Fault::Failed(format!(
                        "{file} has no {} changes.",
                        if staged { "staged" } else { "unstaged" }
                    ))
                })?;
            let d = r
                .file_diff(&entry.path, entry.area, entry.orig_path.as_deref())
                .await?;
            render_diff(&d)
        }
        "recent_commits" => {
            let (_, _, root) = resolve(state, args)?;
            let rev = args
                .get("branch")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            if let Some(r) = &rev {
                crate::git::validate::ref_name(r)?;
            }
            let r = Repo {
                git: &git,
                path: &root,
            };
            let page = r
                .log(&LogQuery {
                    rev,
                    skip: 0,
                    limit: limit_arg(args, 20, 100),
                    search: None,
                    path: None,
                    content: None,
                    regex: false,
                    since: None,
                    until: None,
                })
                .await?;
            pretty(&json!(page
                .commits
                .iter()
                .map(|c| json!({
                    "hash": c.hash,
                    "author": c.author_name,
                    "email": c.author_email,
                    "date": iso_date(c.author_time),
                    "subject": c.subject,
                    "refs": c.refs,
                    "merge": c.parents.len() > 1,
                }))
                .collect::<Vec<_>>()))
        }
        "file_timeline" => {
            let (_, _, root) = resolve(state, args)?;
            let file = file_arg(args)?;
            let r = Repo {
                git: &git,
                path: &root,
            };
            pretty(&r.file_timeline(file, limit_arg(args, 30, 200)).await?)
        }
        "file_credits" => {
            let (_, _, root) = resolve(state, args)?;
            let file = file_arg(args)?;
            let r = Repo {
                git: &git,
                path: &root,
            };
            pretty(&r.file_attribution(file).await?)
        }
        _ => return Err(Fault::Unknown(name.to_string())),
    };
    Ok(cap(text))
}

/// The `path` argument of a tool that reads one file: relative to the repository, no `..`, and
/// never a sensitive file. One rule for every such tool, so none of them is the way round another.
fn file_arg(args: &Value) -> Result<&str, Fault> {
    let file = text_arg(args, "path")?;
    crate::git::validate::rel_path(file)?;
    if crate::ai::is_sensitive(file) {
        return Err(bad(
            "That file looks sensitive (keys, .env files…), so GitPilot doesn't hand it to an agent.",
        ));
    }
    Ok(file)
}

async fn list_repositories(state: &AppState, git: &Git) -> Result<String, Fault> {
    let records = state.db(crate::db::list)?;
    let mut out = Vec::new();
    for rec in records {
        let path = PathBuf::from(&rec.path);
        let mut entry = json!({ "id": rec.id, "name": rec.name, "path": rec.path });
        if path.is_dir() {
            let r = Repo { git, path: &path };
            if let Ok(st) = r.status().await {
                entry["branch"] = json!(st.branch.head);
                entry["changedFiles"] = json!(st.files.len());
                entry["ahead"] = json!(st.branch.ahead);
                entry["behind"] = json!(st.branch.behind);
            }
        } else {
            entry["missing"] = json!(true);
        }
        out.push(entry);
    }
    Ok(pretty(&json!(out)))
}

fn pretty<T: serde::Serialize>(v: &T) -> String {
    serde_json::to_string_pretty(v).unwrap_or_default()
}

/// Cuts at a character boundary and says so, rather than handing over half a line silently.
fn cap(mut text: String) -> String {
    if text.len() <= MAX_TEXT {
        return text;
    }
    let mut end = MAX_TEXT;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    text.truncate(end);
    text.push_str("\n… cut short here; the rest is too long to send.");
    text
}

/// A unified diff, as `git diff` would print it, from the parsed form the app uses.
fn render_diff(d: &crate::git::diff::FileDiff) -> String {
    use crate::git::diff::LineKind;
    let old = d.old_path.as_deref().map(|p| format!("a/{p}"));
    let new = d.new_path.as_deref().map(|p| format!("b/{p}"));
    let mut out = format!(
        "--- {}\n+++ {}\n",
        old.as_deref().unwrap_or("/dev/null"),
        new.as_deref().unwrap_or("/dev/null")
    );
    if d.binary || d.image.is_some() {
        out.push_str("Binary file; there is no text diff to show.\n");
        return out;
    }
    for h in &d.hunks {
        out.push_str(&h.header);
        out.push('\n');
        for l in &h.lines {
            let prefix = match l.kind {
                LineKind::Add => "+",
                LineKind::Del => "-",
                LineKind::NoNewline => "",
                _ => " ",
            };
            out.push_str(prefix);
            out.push_str(&l.content);
            out.push('\n');
        }
    }
    if d.truncated {
        out.push_str("… the diff is very large and was cut short.\n");
    }
    out
}

/// `2026-12-09T14:03:00Z` from Unix seconds: agents read dates, not epoch numbers.
fn iso_date(secs: i64) -> String {
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    // Days to civil date (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_come_out_as_dates() {
        assert_eq!(iso_date(0), "1970-01-01T00:00:00Z");
        assert_eq!(iso_date(951_782_400), "2000-02-29T00:00:00Z");
        assert_eq!(iso_date(1_798_761_599), "2026-12-31T23:59:59Z");
        assert_eq!(iso_date(-1), "1969-12-31T23:59:59Z");
    }

    #[test]
    fn a_long_answer_is_cut_on_a_character_and_says_so() {
        let text = "é".repeat(MAX_TEXT);
        let cut = cap(text);
        assert!(cut.len() < MAX_TEXT + 100);
        assert!(cut.ends_with("too long to send."));
        assert_eq!(cap("short".into()), "short");
    }

    #[test]
    fn every_tool_on_the_settings_page_is_served_with_a_schema() {
        let tools = tool_list();
        assert_eq!(tools.len(), MCP_TOOLS.len());
        for t in &tools {
            assert_eq!(t["inputSchema"]["type"], "object");
            assert_eq!(t["annotations"]["readOnlyHint"], true);
            // A tool that needs a repository says so; only the listing doesn't.
            let needs_repo = t["inputSchema"]["required"]
                .as_array()
                .unwrap()
                .iter()
                .any(|r| r == "repo");
            assert_eq!(
                needs_repo,
                t["name"] != "list_repositories",
                "{}",
                t["name"]
            );
        }
    }

    #[test]
    fn the_version_asked_for_is_the_one_answered_when_it_is_known() {
        let v = initialize(&json!({ "protocolVersion": "2025-06-18" }));
        assert_eq!(v["protocolVersion"], "2025-06-18");
        let v = initialize(&json!({ "protocolVersion": "1999-01-01" }));
        assert_eq!(v["protocolVersion"], VERSIONS[0]);
        assert_eq!(v["serverInfo"]["name"], MCP_SERVER_NAME);
    }
}
