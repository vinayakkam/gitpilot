//! Which coding agents are at work in a repository right now.
//!
//! Read from the process list: a program GitPilot recognises as a coding agent (by its own name,
//! or for the Node and Python ones by the package on its command line) whose working folder is
//! the repository or somewhere inside it. That is the same evidence a person would use -- "Claude
//! Code is running in that folder" -- and it says nothing about which agent wrote which byte. The
//! UI words it that way: a file changing while exactly one agent is running there is "being
//! written by" it; with two, it says both; with none, it is you.
//!
//! Only names, ids and start times leave this module: never a command line, which can hold a
//! prompt or a key.

use std::path::{Path, PathBuf};

use serde::Serialize;
use ts_rs::TS;

/// A coding agent running in the repository.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RunningAgent {
    /// Stable id: `claudeCode`, `openCode`, `codex`, …
    pub id: String,
    /// What to call it: "Claude Code".
    pub name: String,
    /// The process (the oldest, when the agent runs several).
    pub pid: u32,
    /// When it started, Unix seconds.
    #[ts(type = "number")]
    pub started: u64,
    /// The folder it runs in, relative to the repository root (`""` for the root itself).
    pub folder: String,
}

struct Known {
    id: &'static str,
    name: &'static str,
    /// Program names (without `.exe`) that are this agent.
    bins: &'static [&'static str],
    /// For agents run by an interpreter: something on the command line that names the package.
    markers: &'static [&'static str],
}

const KNOWN: &[Known] = &[
    Known {
        id: "claudeCode",
        name: "Claude Code",
        bins: &["claude"],
        markers: &["@anthropic-ai/claude-code", "claude-code/cli"],
    },
    Known {
        id: "openCode",
        name: "OpenCode",
        bins: &["opencode"],
        markers: &["@opencode/cli", "opencode-ai"],
    },
    Known {
        id: "codex",
        name: "Codex",
        bins: &["codex"],
        markers: &["@openai/codex"],
    },
    Known {
        id: "gemini",
        name: "Gemini CLI",
        bins: &["gemini"],
        markers: &["@google/gemini-cli"],
    },
    Known {
        id: "copilot",
        name: "GitHub Copilot CLI",
        bins: &["copilot"],
        markers: &["@github/copilot"],
    },
    Known {
        id: "qwen",
        name: "Qwen Code",
        bins: &["qwen"],
        markers: &["@qwen-code/qwen-code"],
    },
    Known {
        id: "cursor",
        name: "Cursor Agent",
        bins: &["cursor-agent"],
        markers: &[],
    },
    Known {
        id: "antigravity",
        name: "Antigravity",
        bins: &["agy"],
        markers: &[],
    },
    Known {
        id: "aider",
        name: "Aider",
        bins: &["aider"],
        markers: &["aider-chat", "/aider/", "\\aider\\", "-m aider"],
    },
];

/// Programs that run other programs: for these the command line says what is really running.
const INTERPRETERS: &[&str] = &[
    "node", "bun", "deno", "python", "python3", "pythonw", "uv", "uvx",
];

/// Which agent a process is, from its program name and command line. Pure, so it is tested
/// without starting anything.
pub fn identify(program: &str, cmd: &[String]) -> Option<(&'static str, &'static str)> {
    // Split on both separators: a Windows path read on Linux (or the reverse) still names a
    // program, and `Path` only knows its own platform's separator.
    let stem = program
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or_default()
        .to_ascii_lowercase();
    let stem = stem.strip_suffix(".exe").unwrap_or(&stem).to_string();
    if let Some(k) = KNOWN.iter().find(|k| k.bins.contains(&stem.as_str())) {
        return Some((k.id, k.name));
    }
    if !INTERPRETERS.contains(&stem.as_str()) && !stem.starts_with("python") {
        return None;
    }
    let line = cmd.join(" ").to_ascii_lowercase().replace('\\', "/");
    KNOWN
        .iter()
        .find(|k| {
            k.markers
                .iter()
                .any(|m| line.contains(&m.to_ascii_lowercase().replace('\\', "/")))
        })
        .map(|k| (k.id, k.name))
}

/// `dir` relative to `root` when it is the root or inside it. Windows paths compare without case.
pub fn relative_inside(dir: &Path, root: &Path) -> Option<String> {
    let plain = |p: &Path| {
        let s = p.to_string_lossy().replace('\\', "/");
        s.strip_prefix("//?/")
            .unwrap_or(&s)
            .trim_end_matches('/')
            .to_string()
    };
    let fold = |s: &str| {
        if cfg!(windows) {
            s.to_lowercase()
        } else {
            s.to_string()
        }
    };
    let (orig, r) = (plain(dir), plain(root));
    let (d, r) = (fold(&orig), fold(&r));
    if d == r {
        return Some(String::new());
    }
    let rest = d.strip_prefix(&format!("{r}/"))?;
    // The original spelling of the rest, not the lower-cased one.
    orig.get(orig.len() - rest.len()..).map(str::to_string)
}

/// The coding agents whose working folder is in `root`, one per agent and folder (its oldest
/// process there: a CLI often runs helpers of its own in the same folder).
pub fn running_in(root: &Path) -> Vec<RunningAgent> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    let root: PathBuf = std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf());
    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing()
            .with_cwd(UpdateKind::Always)
            .with_cmd(UpdateKind::Always)
            .with_exe(UpdateKind::Always),
    );
    let mut out: Vec<RunningAgent> = Vec::new();
    for p in sys.processes().values() {
        let Some(cwd) = p.cwd() else { continue };
        let Some(folder) = relative_inside(cwd, &root) else {
            continue;
        };
        let program = p
            .exe()
            .map(|e| e.to_string_lossy().into_owned())
            .unwrap_or_else(|| p.name().to_string_lossy().into_owned());
        let cmd: Vec<String> = p
            .cmd()
            .iter()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        let Some((id, name)) = identify(&program, &cmd) else {
            continue;
        };
        let found = RunningAgent {
            id: id.into(),
            name: name.into(),
            pid: p.pid().as_u32(),
            started: p.start_time(),
            folder,
        };
        // One per agent *and folder*: a CLI's own helpers share its folder, while two sessions
        // started in different folders are two collaborators.
        match out
            .iter_mut()
            .find(|a| a.id == found.id && a.folder == found.folder)
        {
            Some(a) if found.started < a.started => *a = found,
            Some(_) => {}
            None => out.push(found),
        }
    }
    out.sort_by_key(|a| a.started);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(a: &[&str]) -> Vec<String> {
        a.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn agents_are_known_by_their_own_program() {
        assert_eq!(
            identify("/home/ada/.local/bin/claude", &[]),
            Some(("claudeCode", "Claude Code"))
        );
        assert_eq!(
            identify("C:\\Users\\ada\\.local\\bin\\claude.exe", &[]).map(|a| a.0),
            Some("claudeCode")
        );
        assert_eq!(
            identify("/usr/bin/opencode", &[]).map(|a| a.0),
            Some("openCode")
        );
        assert_eq!(identify("codex", &[]).map(|a| a.1), Some("Codex"));
        assert_eq!(identify("agy.exe", &[]).map(|a| a.0), Some("antigravity"));
    }

    #[test]
    fn agents_run_by_node_or_python_are_known_by_their_package() {
        let node = args(&[
            "node",
            "/usr/lib/node_modules/@anthropic-ai/claude-code/cli.js",
        ]);
        assert_eq!(
            identify("/usr/bin/node", &node).map(|a| a.0),
            Some("claudeCode")
        );
        let win = args(&[
            "node.exe",
            "C:\\Users\\ada\\AppData\\Roaming\\npm\\node_modules\\@google\\gemini-cli\\dist\\index.js",
        ]);
        assert_eq!(identify("node.exe", &win).map(|a| a.0), Some("gemini"));
        let aider = args(&["python3", "-m", "aider", "--model", "x"]);
        assert_eq!(identify("python3.12", &aider).map(|a| a.0), Some("aider"));
    }

    #[test]
    fn other_programs_are_not_agents() {
        // Node running something else, an editor, and a program merely mentioning an agent.
        assert_eq!(identify("node", &args(&["node", "vite"])), None);
        assert_eq!(identify("code", &args(&["code", "."])), None);
        assert_eq!(
            identify("grep", &args(&["grep", "@anthropic-ai/claude-code"])),
            None
        );
        assert_eq!(identify("claude-desktop", &[]), None);
    }

    #[test]
    fn a_folder_counts_when_it_is_the_repository_or_inside_it() {
        let root = Path::new("/home/ada/code/acme");
        assert_eq!(
            relative_inside(Path::new("/home/ada/code/acme"), root).as_deref(),
            Some("")
        );
        assert_eq!(
            relative_inside(Path::new("/home/ada/code/acme/src/app"), root).as_deref(),
            Some("src/app")
        );
        // A sibling whose name starts the same is not inside.
        assert_eq!(
            relative_inside(Path::new("/home/ada/code/acme-old"), root),
            None
        );
        assert_eq!(relative_inside(Path::new("/home/ada/code"), root), None);
    }

    #[cfg(windows)]
    #[test]
    fn windows_folders_compare_without_case_or_the_long_path_prefix() {
        let root = Path::new(r"\\?\D:\Code\Acme");
        assert_eq!(
            relative_inside(Path::new(r"d:\code\acme\Src"), root).as_deref(),
            Some("Src")
        );
    }

    /// Prints the agents running in this checkout -- run from a Claude Code session, it should
    /// name Claude Code. `cargo test -- --ignored what_runs_here --nocapture`
    #[test]
    #[ignore = "depends on what is running on this machine"]
    fn what_runs_here() {
        let here = Path::new(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .to_path_buf();
        let root = std::env::var_os("GITPILOT_AGENTS_ROOT")
            .map(PathBuf::from)
            .unwrap_or(here);
        for a in running_in(&root) {
            println!(
                "{} pid {} in '{}' since {}",
                a.name, a.pid, a.folder, a.started
            );
        }
    }

    #[test]
    fn looking_finds_nothing_in_an_empty_folder_and_never_fails() {
        let t = tempfile::tempdir().unwrap();
        assert!(running_in(t.path()).is_empty());
    }
}
