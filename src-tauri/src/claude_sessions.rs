//! Which Claude Code sessions and subagents are writing in a repository, and with which model.
//!
//! The process list (`agents.rs`) sees one `claude` process however many subagents it runs, and
//! nothing about models. Claude Code itself records every session as a transcript under
//! `~/.claude/projects/<folder>/<session>.jsonl`, and each subagent under
//! `<session>/subagents/agent-<id>.jsonl` with a `.meta.json` beside it. Each reply in those files
//! names its model, and each Write/Edit call names the file it wrote. That is direct evidence of
//! who wrote which file, which the process list can never be.
//!
//! Only reads, and only the end of recently changed transcripts. Only the model, the subagent's
//! own short description, its type and the repository-relative paths it wrote leave this module:
//! never a prompt, a reply, a command or a file's content.

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use ts_rs::TS;

use crate::agents::relative_inside;

/// A session or subagent that wrote in the repository recently.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AgentWriter {
    /// The session id, or the subagent's id.
    pub id: String,
    /// True for a subagent, false for a Claude Code session itself.
    pub subagent: bool,
    /// The session this belongs to (its own id for a session).
    pub session: String,
    /// "Claude Code", or the subagent's description ("Writes the Python files").
    pub label: String,
    /// The subagent's type ("general-purpose", "Explore"), if it is one.
    pub agent_type: Option<String>,
    /// The model it last answered with: `claude-haiku-5-5`.
    pub model: Option<String>,
    /// When its transcript last changed, Unix milliseconds.
    #[ts(type = "number")]
    pub active: u64,
    /// The subagent said it has finished.
    pub finished: bool,
    /// Files it wrote in the repository, newest first.
    pub files: Vec<WrittenFile>,
}

/// One file a writer wrote, and when (Unix milliseconds).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct WrittenFile {
    pub path: String,
    #[ts(type = "number")]
    pub at: u64,
}

/// Transcripts untouched for longer than this are not "at work".
pub const ACTIVE_WINDOW: Duration = Duration::from_secs(15 * 60);
/// The most of a transcript's end that is read. Transcripts reach megabytes; the recent writes are
/// at the end.
const TAIL: u64 = 768 * 1024;
const MAX_FILES: usize = 60;
/// Tools that write a file, and the input field that names it.
const WRITE_TOOLS: &[(&str, &str)] = &[
    ("Write", "file_path"),
    ("Edit", "file_path"),
    ("MultiEdit", "file_path"),
    ("NotebookEdit", "notebook_path"),
];

/// Claude Code's own folder: `$CLAUDE_CONFIG_DIR`, else `~/.claude`.
pub fn claude_dir() -> Option<PathBuf> {
    if let Some(d) = std::env::var_os("CLAUDE_CONFIG_DIR").filter(|d| !d.is_empty()) {
        return Some(PathBuf::from(d));
    }
    dirs::home_dir().map(|h| h.join(".claude"))
}

/// The folder name Claude Code gives a working directory: every character that isn't an ASCII
/// letter or digit becomes `-` (`/home/me/my.app` → `-home-me-my-app`).
pub fn project_key(dir: &Path) -> String {
    dir.to_string_lossy()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect()
}

/// "2026-12-18T04:02:25.903Z" as Unix milliseconds. Only the UTC form Claude Code writes.
pub fn parse_time(s: &str) -> Option<u64> {
    let b = s.as_bytes();
    if b.len() < 20 || b[4] != b'-' || b[7] != b'-' || b[10] != b'T' || !s.ends_with('Z') {
        return None;
    }
    let num = |r: std::ops::Range<usize>| s.get(r)?.parse::<i64>().ok();
    let (y, mo, d) = (num(0..4)?, num(5..7)?, num(8..10)?);
    let (h, mi, sec) = (num(11..13)?, num(14..16)?, num(17..19)?);
    let ms = match s.get(19..s.len() - 1) {
        Some(f) if f.starts_with('.') && f.len() > 1 => {
            let digits = &f[1..f.len().min(4)];
            digits.parse::<i64>().ok()? * 10_i64.pow(3 - digits.len() as u32)
        }
        _ => 0,
    };
    // Days from the civil date (Howard Hinnant's algorithm).
    let y2 = if mo <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let mp = (mo + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    u64::try_from(((days * 24 + h) * 60 + mi) * 60_000 + sec * 1000 + ms).ok()
}

/// What one transcript says: its last model, its working folder, the files written in `root`.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Reading {
    pub model: Option<String>,
    pub cwd: Option<String>,
    pub files: Vec<WrittenFile>,
}

/// Reads transcript lines (JSON, one per line). Unparseable lines -- a half-written last line,
/// a format change -- are skipped.
pub fn read_lines(text: &str, root: &Path) -> Reading {
    let mut out = Reading::default();
    for line in text.lines() {
        let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else {
            continue;
        };
        if let Some(cwd) = v.get("cwd").and_then(|c| c.as_str()) {
            out.cwd = Some(cwd.to_string());
        }
        if v.get("type").and_then(|t| t.as_str()) != Some("assistant") {
            continue;
        }
        let Some(msg) = v.get("message") else {
            continue;
        };
        if let Some(m) = msg.get("model").and_then(|m| m.as_str()) {
            // `<synthetic>` marks messages Claude Code made up itself (errors, interruptions).
            if !m.starts_with('<') && !m.is_empty() {
                out.model = Some(m.to_string());
            }
        }
        let at = v
            .get("timestamp")
            .and_then(|t| t.as_str())
            .and_then(parse_time)
            .unwrap_or(0);
        let Some(content) = msg.get("content").and_then(|c| c.as_array()) else {
            continue;
        };
        for c in content {
            if c.get("type").and_then(|t| t.as_str()) != Some("tool_use") {
                continue;
            }
            let name = c.get("name").and_then(|n| n.as_str()).unwrap_or("");
            let Some((_, field)) = WRITE_TOOLS.iter().find(|(t, _)| *t == name) else {
                continue;
            };
            let Some(fp) = c
                .get("input")
                .and_then(|i| i.get(*field))
                .and_then(|f| f.as_str())
            else {
                continue;
            };
            match relative_inside(Path::new(fp), root) {
                Some(rel) if !rel.is_empty() => {
                    out.files.retain(|f| f.path != rel);
                    out.files.push(WrittenFile { path: rel, at });
                }
                _ => {}
            }
        }
    }
    out.files.reverse();
    out.files.truncate(MAX_FILES);
    out
}

fn tail(path: &Path) -> Option<String> {
    let mut f = File::open(path).ok()?;
    let len = f.metadata().ok()?.len();
    let start = len.saturating_sub(TAIL);
    f.seek(SeekFrom::Start(start)).ok()?;
    let mut buf = Vec::with_capacity((len - start) as usize);
    f.read_to_end(&mut buf).ok()?;
    let mut text = String::from_utf8_lossy(&buf).into_owned();
    if start > 0 {
        // The first line is cut in the middle.
        text = text
            .split_once('\n')
            .map(|(_, r)| r.to_string())
            .unwrap_or_default();
    }
    Some(text)
}

fn modified_ms(path: &Path) -> Option<u64> {
    let m = std::fs::metadata(path).ok()?.modified().ok()?;
    Some(m.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

/// The subagent's `.meta.json`: description, type, model alias, finished.
fn meta(path: &Path) -> (Option<String>, Option<String>, Option<String>, bool) {
    let Some(v) = std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
    else {
        return (None, None, None, false);
    };
    let s = |k: &str| v.get(k).and_then(|x| x.as_str()).map(str::to_string);
    let finished = v.get("finished").and_then(|f| f.as_bool()).unwrap_or(false);
    (s("description"), s("agentType"), s("model"), finished)
}

/// Whether a writer belongs in this repository: it wrote here, or it works here.
fn belongs(r: &Reading, root: &Path) -> bool {
    !r.files.is_empty()
        || r.cwd
            .as_deref()
            .is_some_and(|c| relative_inside(Path::new(c), root).is_some())
}

/// The sessions and subagents active in `root` within `window` of `now`, newest first. `claude`
/// is Claude Code's folder (see `claude_dir`).
pub fn writers_in(
    claude: &Path,
    root: &Path,
    now: SystemTime,
    window: Duration,
) -> Vec<AgentWriter> {
    let root: PathBuf = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let key = project_key(&root);
    let since = now
        .checked_sub(window)
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let Ok(projects) = std::fs::read_dir(claude.join("projects")) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for p in projects.flatten() {
        let name = p.file_name().to_string_lossy().into_owned();
        // The repository's own folder, or a folder above it (a session started in the parent can
        // still write here). The key loses '/' vs '-', so the paths decide in the end.
        if !(name == key || key.starts_with(&format!("{name}-"))) {
            continue;
        }
        let dir = p.path();
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for e in entries.flatten() {
            let path = e.path();
            if path.extension().and_then(|x| x.to_str()) != Some("jsonl") {
                continue;
            }
            let Some(session) = path.file_stem().map(|s| s.to_string_lossy().into_owned()) else {
                continue;
            };
            if let Some(active) = modified_ms(&path).filter(|m| *m >= since) {
                if let Some(text) = tail(&path) {
                    let r = read_lines(&text, &root);
                    if belongs(&r, &root) {
                        out.push(AgentWriter {
                            id: session.clone(),
                            subagent: false,
                            session: session.clone(),
                            label: "Claude Code".into(),
                            agent_type: None,
                            model: r.model,
                            active,
                            finished: false,
                            files: r.files,
                        });
                    }
                }
            }
            // Its subagents, whether or not the session's own file changed lately.
            let Ok(subs) = std::fs::read_dir(dir.join(&session).join("subagents")) else {
                continue;
            };
            for s in subs.flatten() {
                let sp = s.path();
                let file = sp
                    .file_name()
                    .map(|f| f.to_string_lossy().into_owned())
                    .unwrap_or_default();
                let Some(id) = file
                    .strip_prefix("agent-")
                    .and_then(|f| f.strip_suffix(".jsonl"))
                else {
                    continue;
                };
                let Some(active) = modified_ms(&sp).filter(|m| *m >= since) else {
                    continue;
                };
                let Some(text) = tail(&sp) else { continue };
                let r = read_lines(&text, &root);
                if !belongs(&r, &root) {
                    continue;
                }
                let (description, agent_type, alias, finished) =
                    meta(&sp.with_file_name(format!("agent-{id}.meta.json")));
                out.push(AgentWriter {
                    id: id.to_string(),
                    subagent: true,
                    session: session.clone(),
                    label: description.unwrap_or_else(|| "Subagent".into()),
                    agent_type,
                    model: r.model.or(alias),
                    active,
                    finished,
                    files: r.files,
                });
            }
        }
    }
    out.sort_by_key(|a| std::cmp::Reverse(a.active));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn assistant(model: &str, at: &str, tool: &str, file: &str) -> String {
        serde_json::json!({
            "type": "assistant", "timestamp": at, "cwd": "/elsewhere",
            "message": { "model": model, "content": [
                { "type": "text", "text": "a secret plan" },
                { "type": "tool_use", "name": tool, "input": { "file_path": file, "content": "SECRET" } }
            ]}
        })
        .to_string()
    }

    #[test]
    fn keys_and_times_match_claude_codes() {
        assert_eq!(project_key(Path::new("/home/kvk/test")), "-home-kvk-test");
        assert_eq!(
            project_key(Path::new("/home/kvk/.config/x_y")),
            "-home-kvk--config-x-y"
        );
        assert_eq!(parse_time("1970-01-01T00:00:01.5Z"), Some(1500));
        assert_eq!(
            parse_time("2026-12-18T04:02:25.903Z"),
            Some(1_797_566_545_903)
        );
        assert_eq!(parse_time("2026-12-18T04:02:25Z"), Some(1_797_566_545_000));
        assert_eq!(parse_time("yesterday"), None);
    }

    #[test]
    fn reads_the_model_and_the_files_written_here_only() {
        let root = Path::new("/repo");
        let text = [
            assistant(
                "claude-opus-5-5",
                "2026-12-18T04:00:00Z",
                "Write",
                "/repo/a.py",
            ),
            "{ not json".into(),
            assistant(
                "claude-haiku-5-5",
                "2026-12-18T04:00:05Z",
                "Edit",
                "/repo/src/b.ts",
            ),
            assistant(
                "claude-haiku-5-5",
                "2026-12-18T04:00:09Z",
                "Write",
                "/other/c.py",
            ),
            assistant("<synthetic>", "2026-12-18T04:00:10Z", "Read", "/repo/a.py"),
            assistant(
                "claude-haiku-5-5",
                "2026-12-18T04:00:12Z",
                "Write",
                "/repo/a.py",
            ),
        ]
        .join("\n");
        let r = read_lines(&text, root);
        assert_eq!(r.model.as_deref(), Some("claude-haiku-5-5"));
        let paths: Vec<_> = r.files.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, ["a.py", "src/b.ts"]);
        assert_eq!(r.files[0].at, parse_time("2026-12-18T04:00:12Z").unwrap());
    }

    #[test]
    fn finds_sessions_and_subagents_with_their_models_and_nothing_else() {
        let claude = tempfile::tempdir().unwrap();
        let repo = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(repo.path()).unwrap();
        let proj = claude.path().join("projects").join(project_key(&root));
        let subs = proj.join("s1").join("subagents");
        fs::create_dir_all(&subs).unwrap();
        let f = |n: &str| root.join(n).to_string_lossy().into_owned();
        fs::write(
            proj.join("s1.jsonl"),
            assistant(
                "claude-opus-5-5",
                "2026-12-18T04:00:00Z",
                "Write",
                &f("main.rs"),
            ),
        )
        .unwrap();
        fs::write(
            subs.join("agent-a1.jsonl"),
            assistant(
                "claude-haiku-5-5",
                "2026-12-18T04:00:01Z",
                "Write",
                &f("py/a.py"),
            ),
        )
        .unwrap();
        fs::write(subs.join("agent-a1.meta.json"), r#"{"agentType":"general-purpose","description":"Agent A writes Python","model":"haiku","finished":false}"#).unwrap();
        fs::write(
            subs.join("agent-a2.jsonl"),
            assistant(
                "claude-sonnet-5-5",
                "2026-12-18T04:00:02Z",
                "Edit",
                &f("web/x.js"),
            ),
        )
        .unwrap();
        // Another project's session is not read.
        let other = claude.path().join("projects").join("-somewhere-else");
        fs::create_dir_all(&other).unwrap();
        fs::write(
            other.join("s9.jsonl"),
            assistant(
                "claude-opus-5-5",
                "2026-12-18T04:00:00Z",
                "Write",
                "/somewhere/else/z",
            ),
        )
        .unwrap();

        let w = writers_in(claude.path(), &root, SystemTime::now(), ACTIVE_WINDOW);
        assert_eq!(w.len(), 3);
        let a1 = w.iter().find(|x| x.id == "a1").unwrap();
        assert!(a1.subagent);
        assert_eq!(a1.session, "s1");
        assert_eq!(a1.label, "Agent A writes Python");
        assert_eq!(a1.agent_type.as_deref(), Some("general-purpose"));
        assert_eq!(a1.model.as_deref(), Some("claude-haiku-5-5"));
        assert_eq!(a1.files[0].path, "py/a.py");
        let a2 = w.iter().find(|x| x.id == "a2").unwrap();
        assert_eq!(a2.label, "Subagent");
        assert_eq!(a2.model.as_deref(), Some("claude-sonnet-5-5"));
        let s1 = w.iter().find(|x| x.id == "s1").unwrap();
        assert!(!s1.subagent);
        assert_eq!(s1.model.as_deref(), Some("claude-opus-5-5"));
        // Nothing from the conversation crosses: no prompt, reply or file content.
        let json = serde_json::to_string(&w).unwrap();
        assert!(!json.contains("SECRET") && !json.contains("secret plan"));

        // Old transcripts are not at work.
        let later = SystemTime::now() + Duration::from_secs(3600);
        assert!(writers_in(claude.path(), &root, later, ACTIVE_WINDOW).is_empty());
    }
}
