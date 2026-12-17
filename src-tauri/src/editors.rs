//! Code editors and a plain terminal: finding the installed ones and opening a repository or a
//! file at a line in them. No shell is ever involved; paths are separate argv entries.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::Serialize;
use ts_rs::TS;

use crate::error::{AppError, AppResult, ErrorKind};

/// How an editor is told to jump to a line.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Goto {
    /// `--goto file:line` (VS Code and its forks).
    Flag,
    /// `file:line` (Zed, Sublime Text).
    Suffix,
    /// `--line N file` (JetBrains IDEs, Kate).
    LineFlag,
    /// `+N file` (gedit, Emacs).
    Plus,
    /// `-nN file` (Notepad++).
    DashN,
}

struct Known {
    id: &'static str,
    name: &'static str,
    bins: &'static [&'static str],
    goto: Goto,
    /// Opening a file also opens the repository folder (keeps the workspace).
    with_folder: bool,
    /// Windows install locations under %LOCALAPPDATA% / %ProgramFiles%.
    windows: &'static [&'static str],
}

const KNOWN: &[Known] = &[
    Known {
        id: "vscode",
        name: "Visual Studio Code",
        bins: &["code"],
        goto: Goto::Flag,
        with_folder: true,
        windows: &[
            "Programs/Microsoft VS Code/Code.exe",
            "Microsoft VS Code/Code.exe",
        ],
    },
    Known {
        id: "vscodium",
        name: "VSCodium",
        bins: &["codium", "vscodium"],
        goto: Goto::Flag,
        with_folder: true,
        windows: &["Programs/VSCodium/VSCodium.exe", "VSCodium/VSCodium.exe"],
    },
    Known {
        id: "cursor",
        name: "Cursor",
        bins: &["cursor"],
        goto: Goto::Flag,
        with_folder: true,
        windows: &["Programs/cursor/Cursor.exe", "Programs/Cursor/Cursor.exe"],
    },
    Known {
        id: "windsurf",
        name: "Windsurf",
        bins: &["windsurf"],
        goto: Goto::Flag,
        with_folder: true,
        windows: &["Programs/Windsurf/Windsurf.exe", "Windsurf/Windsurf.exe"],
    },
    Known {
        id: "trae",
        name: "Trae",
        bins: &["trae"],
        goto: Goto::Flag,
        with_folder: true,
        windows: &["Programs/Trae/Trae.exe", "Programs/Trae CN/Trae.exe"],
    },
    Known {
        id: "vscode-insiders",
        name: "VS Code Insiders",
        bins: &["code-insiders"],
        goto: Goto::Flag,
        with_folder: true,
        windows: &[
            "Programs/Microsoft VS Code Insiders/Code - Insiders.exe",
            "Microsoft VS Code Insiders/Code - Insiders.exe",
        ],
    },
    // Google's agent-first IDE (0.8.0). Built on VS Code, so it takes `--goto file:line` like
    // the rest of that family. Its command is called different things depending on how it was
    // installed -- the IDE's own "install command in PATH" has used `antigravity`,
    // `antigravity-ide` and `agy-ide` -- so all three are looked for. (`agy` on its own is the
    // separate Antigravity CLI agent, not the editor, and is deliberately not here.)
    //
    // Since Antigravity 2 (0.8.6) the name "Antigravity" -- and the old install folder -- belong
    // to Google's agent hub, which is not an editor and ignores a folder on its command line, so
    // handing it the repository opened the hub and not the project. The editor is now a separate
    // install, "Antigravity IDE" (`Antigravity IDE.exe` on Windows, `~/.local/share/antigravity-ide`
    // on Linux, both per the hub's own installer). `is_agent_hub` keeps the hub out.
    Known {
        id: "antigravity",
        name: "Antigravity IDE",
        bins: &["antigravity-ide", "agy-ide", "antigravity"],
        goto: Goto::Flag,
        with_folder: true,
        windows: &[
            "Programs/Antigravity IDE/Antigravity IDE.exe",
            "Programs/Antigravity IDE/Antigravity.exe",
            "Programs/Antigravity/Antigravity.exe",
            "Antigravity/Antigravity.exe",
        ],
    },
    Known {
        id: "zed",
        name: "Zed",
        bins: &["zed", "zeditor", "zedit"],
        goto: Goto::Suffix,
        with_folder: true,
        windows: &["Programs/Zed/zed.exe"],
    },
    Known {
        id: "sublime",
        name: "Sublime Text",
        bins: &["subl", "sublime_text"],
        goto: Goto::Suffix,
        with_folder: false,
        windows: &["Sublime Text/subl.exe", "Sublime Text 3/subl.exe"],
    },
    Known {
        id: "idea",
        name: "IntelliJ IDEA",
        bins: &[
            "idea",
            "idea.sh",
            "intellij-idea-ultimate",
            "intellij-idea-community",
        ],
        goto: Goto::LineFlag,
        with_folder: false,
        windows: &[
            "JetBrains/Toolbox/scripts/idea.cmd",
            "JetBrains/Toolbox/apps/*/idea64.exe",
            "JetBrains/*/bin/idea64.exe",
            "Programs/IntelliJ IDEA/bin/idea64.exe",
        ],
    },
    Known {
        id: "pycharm",
        name: "PyCharm",
        bins: &[
            "pycharm",
            "pycharm.sh",
            "pycharm-professional",
            "pycharm-community",
        ],
        goto: Goto::LineFlag,
        with_folder: false,
        windows: &[
            "JetBrains/Toolbox/scripts/pycharm.cmd",
            "JetBrains/Toolbox/apps/*/pycharm64.exe",
            "JetBrains/*/bin/pycharm64.exe",
            "Programs/PyCharm/bin/pycharm64.exe",
        ],
    },
    Known {
        id: "webstorm",
        name: "WebStorm",
        bins: &["webstorm", "webstorm.sh"],
        goto: Goto::LineFlag,
        with_folder: false,
        windows: &[
            "JetBrains/Toolbox/scripts/webstorm.cmd",
            "JetBrains/Toolbox/apps/*/webstorm64.exe",
            "JetBrains/*/bin/webstorm64.exe",
            "Programs/WebStorm/bin/webstorm64.exe",
        ],
    },
    Known {
        id: "rustrover",
        name: "RustRover",
        bins: &["rustrover", "rustrover.sh"],
        goto: Goto::LineFlag,
        with_folder: false,
        windows: &[
            "JetBrains/Toolbox/scripts/rustrover.cmd",
            "JetBrains/Toolbox/apps/*/rustrover64.exe",
            "JetBrains/*/bin/rustrover64.exe",
            "Programs/RustRover/bin/rustrover64.exe",
        ],
    },
    Known {
        id: "clion",
        name: "CLion",
        bins: &["clion", "clion.sh"],
        goto: Goto::LineFlag,
        with_folder: false,
        windows: &[
            "JetBrains/Toolbox/scripts/clion.cmd",
            "JetBrains/Toolbox/apps/*/clion64.exe",
            "JetBrains/*/bin/clion64.exe",
        ],
    },
    Known {
        id: "goland",
        name: "GoLand",
        bins: &["goland", "goland.sh"],
        goto: Goto::LineFlag,
        with_folder: false,
        windows: &[
            "JetBrains/Toolbox/scripts/goland.cmd",
            "JetBrains/Toolbox/apps/*/goland64.exe",
            "JetBrains/*/bin/goland64.exe",
        ],
    },
    Known {
        id: "phpstorm",
        name: "PhpStorm",
        bins: &["phpstorm", "phpstorm.sh"],
        goto: Goto::LineFlag,
        with_folder: false,
        windows: &[
            "JetBrains/Toolbox/scripts/phpstorm.cmd",
            "JetBrains/Toolbox/apps/*/phpstorm64.exe",
            "JetBrains/*/bin/phpstorm64.exe",
        ],
    },
    Known {
        id: "rubymine",
        name: "RubyMine",
        bins: &["rubymine", "rubymine.sh"],
        goto: Goto::LineFlag,
        with_folder: false,
        windows: &[
            "JetBrains/Toolbox/scripts/rubymine.cmd",
            "JetBrains/Toolbox/apps/*/rubymine64.exe",
            "JetBrains/*/bin/rubymine64.exe",
        ],
    },
    Known {
        id: "rider",
        name: "Rider",
        bins: &["rider", "rider.sh"],
        goto: Goto::LineFlag,
        with_folder: false,
        windows: &[
            "JetBrains/Toolbox/scripts/rider.cmd",
            "JetBrains/Toolbox/apps/*/rider64.exe",
            "JetBrains/*/bin/rider64.exe",
        ],
    },
    Known {
        id: "android-studio",
        name: "Android Studio",
        bins: &["studio", "studio.sh", "android-studio"],
        goto: Goto::LineFlag,
        with_folder: false,
        windows: &[
            "Android/Android Studio/bin/studio64.exe",
            "Programs/Android Studio/bin/studio64.exe",
        ],
    },
    Known {
        id: "notepadpp",
        name: "Notepad++",
        bins: &["notepad++"],
        goto: Goto::DashN,
        with_folder: false,
        windows: &["Notepad++/notepad++.exe"],
    },
    Known {
        id: "emacs",
        name: "Emacs",
        bins: &["emacs"],
        goto: Goto::Plus,
        with_folder: false,
        windows: &["Emacs/*/bin/runemacs.exe"],
    },
    Known {
        id: "geany",
        name: "Geany",
        bins: &["geany"],
        goto: Goto::LineFlag,
        with_folder: false,
        windows: &["Geany/bin/geany.exe"],
    },
    Known {
        id: "kate",
        name: "Kate",
        bins: &["kate"],
        goto: Goto::LineFlag,
        with_folder: false,
        windows: &["Kate/bin/kate.exe"],
    },
    Known {
        id: "gedit",
        name: "gedit",
        bins: &["gedit", "gnome-text-editor"],
        goto: Goto::Plus,
        with_folder: false,
        windows: &[],
    },
];

#[derive(Debug, Clone, Serialize, TS, PartialEq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct EditorInfo {
    /// "vscode", "zed", … or "custom" for the path set in Settings.
    pub id: String,
    pub name: String,
    pub path: String,
}

/// Expands one `*` segment by reading that folder, so "JetBrains/*/bin/idea64.exe" finds an
/// install whose folder carries the version. Only one `*` per pattern, and only one level deep:
/// anything more would mean walking Program Files.
fn expand_star(path: PathBuf) -> Vec<PathBuf> {
    let text = path.to_string_lossy().replace('\\', "/");
    let Some((before, after)) = text.split_once('*') else {
        return vec![path];
    };
    let parent = PathBuf::from(before.trim_end_matches('/'));
    let rest = after.trim_start_matches('/');
    let Ok(entries) = std::fs::read_dir(&parent) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|e| e.path().is_dir())
        .map(|e| e.path().join(rest))
        .collect()
}

fn windows_candidates(rel: &[&str]) -> Vec<PathBuf> {
    [
        "LOCALAPPDATA",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "APPDATA",
        "USERPROFILE",
    ]
    .iter()
    .filter_map(std::env::var_os)
    .flat_map(|base| {
        rel.iter()
            .map(move |r| PathBuf::from(&base).join(r))
            .collect::<Vec<_>>()
    })
    .flat_map(expand_star)
    .collect()
}

fn find(k: &Known) -> Option<PathBuf> {
    // Antigravity's agent hub answers to the editor's old name; it is never the editor.
    let usable = |p: &PathBuf| k.id != "antigravity" || !is_agent_hub(p);
    k.bins
        .iter()
        .filter_map(|b| which::which(b).ok())
        .find(usable)
        .or_else(|| {
            let mut places = if cfg!(windows) {
                windows_candidates(k.windows)
            } else {
                Vec::new()
            };
            places.extend(home_candidates(k.id));
            places.into_iter().find(|p| p.is_file() && usable(p))
        })
}

/// Where an editor installs itself inside the home folder on Linux, for the ones that don't put
/// a command on PATH. Antigravity IDE's own installer unpacks to `~/.local/share/antigravity-ide`.
fn home_candidates(id: &str) -> Vec<PathBuf> {
    if cfg!(windows) || id != "antigravity" {
        return Vec::new();
    }
    let Some(home) = crate::cli::home() else {
        return Vec::new();
    };
    let dir = home.join(".local").join("share").join("antigravity-ide");
    [
        "bin/antigravity-ide",
        "antigravity-ide",
        "bin/antigravity",
        "antigravity",
    ]
    .iter()
    .map(|rel| dir.join(rel))
    .collect()
}

/// Antigravity 2's agent hub rather than an editor: an Electron app whose code is one
/// `resources/app.asar`, where every VS Code-family editor keeps `resources/app/product.json`.
/// Looked for beside the program and one folder up (a `bin/` launcher).
pub fn is_agent_hub(exe: &Path) -> bool {
    let real = std::fs::canonicalize(exe).unwrap_or_else(|_| exe.to_path_buf());
    real.ancestors().skip(1).take(2).any(|dir| {
        let res = dir.join("resources");
        res.join("app.asar").is_file() && !res.join("app").join("product.json").is_file()
    })
}

/// Whether the only Antigravity here is the hub, so the error can say what to install.
fn only_agent_hub() -> bool {
    let hub = |p: &PathBuf| p.is_file() && is_agent_hub(p);
    which::which("antigravity").ok().is_some_and(|p| hub(&p))
        || (cfg!(windows)
            && windows_candidates(&["Programs/Antigravity/Antigravity.exe"])
                .iter()
                .any(hub))
}

/// Editors installed on this machine (plus the custom one from Settings, if it exists).
pub fn detect(custom_path: &str) -> Vec<EditorInfo> {
    let mut out: Vec<EditorInfo> = KNOWN
        .iter()
        .filter_map(|k| {
            find(k).map(|p| EditorInfo {
                id: k.id.into(),
                name: k.name.into(),
                path: p.display().to_string(),
            })
        })
        .collect();
    let c = custom_path.trim();
    if !c.is_empty() && Path::new(c).is_file() {
        out.insert(
            0,
            EditorInfo {
                id: "custom".into(),
                name: Path::new(c)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "Custom editor".into()),
                path: c.into(),
            },
        );
    }
    out
}

/// Arguments that open `file` (absolute) at `line` in the repository `root`.
fn args_for(
    goto: Option<Goto>,
    with_folder: bool,
    root: &Path,
    file: Option<(&Path, Option<u32>)>,
) -> Vec<String> {
    let root_s = root.display().to_string();
    let Some((file, line)) = file else {
        return vec![root_s];
    };
    let f = file.display().to_string();
    let mut args = Vec::new();
    if with_folder {
        args.push(root_s);
    }
    match (goto, line) {
        (Some(Goto::Flag), Some(l)) => args.extend(["--goto".into(), format!("{f}:{l}")]),
        (Some(Goto::Suffix), Some(l)) => args.push(format!("{f}:{l}")),
        (Some(Goto::LineFlag), Some(l)) => args.extend(["--line".into(), l.to_string(), f]),
        (Some(Goto::Plus), Some(l)) => args.extend([format!("+{l}"), f]),
        (Some(Goto::DashN), Some(l)) => args.extend([format!("-n{l}"), f]),
        _ => args.push(f),
    }
    args
}

/// Opens the repository, or one of its files (relative, already validated) at a line.
pub fn open(
    choice: &str,
    custom_path: &str,
    root: &Path,
    file: Option<(&str, Option<u32>)>,
) -> AppResult<()> {
    let (program, known) = if choice == "custom" {
        let c = custom_path.trim();
        if c.is_empty() || !Path::new(c).is_file() {
            return Err(AppError::new(
                ErrorKind::LaunchFailed,
                "The editor set in Settings → Git → External tools doesn't exist. Fix the path or pick another editor.",
            ));
        }
        (PathBuf::from(c), None)
    } else {
        let pick = KNOWN
            .iter()
            .filter(|k| choice.is_empty() || k.id == choice)
            .find_map(|k| find(k).map(|p| (p, k)));
        let (p, k) = pick.ok_or_else(|| {
            if choice == "antigravity" && only_agent_hub() {
                return AppError::new(
                    ErrorKind::LaunchFailed,
                    "The Antigravity on this computer is Google's agent app, which can't open a folder from another program. Install Antigravity IDE (Antigravity offers it in its settings), or pick another editor in Settings → Git → External tools.",
                );
            }
            AppError::new(
                ErrorKind::LaunchFailed,
                if choice.is_empty() {
                    "No code editor was found. Install one (for example Visual Studio Code) or set its path in Settings → Git → External tools."
                } else {
                    "The editor chosen in Settings → Git → External tools isn't installed any more. Pick another one."
                },
            )
        })?;
        (p, Some(k))
    };
    let abs = file.map(|(rel, line)| (root.join(rel), line));
    let args = args_for(
        known.map(|k| k.goto),
        known.is_some_and(|k| k.with_folder),
        root,
        abs.as_ref().map(|(p, l)| (p.as_path(), *l)),
    );
    spawn(&program, &args, root, "The editor couldn't be started.")
}

/// File types that belong in their own viewer rather than a code editor: a PDF in a PDF reader,
/// a picture in an image viewer. Deliberately a list of documents and media and nothing that
/// runs -- the system's default app for a `.sh`, `.bat` or `.exe` is the program itself.
pub const DOCUMENT_EXTENSIONS: &[&str] = &[
    "pdf", "png", "jpg", "jpeg", "gif", "webp", "bmp", "tif", "tiff", "ico", "heic", "avif", "mp3",
    "wav", "ogg", "flac", "m4a", "mp4", "mov", "mkv", "webm", "avi", "doc", "docx", "xls", "xlsx",
    "ppt", "pptx", "odt", "ods", "odp", "rtf", "epub", "psd", "xcf",
];

/// Whether a file opens in the system's viewer for it rather than in the editor.
pub fn is_document(path: &str) -> bool {
    Path::new(path)
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| DOCUMENT_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
}

/// Opens a terminal window in `root`: Windows Terminal or a new console on Windows, the
/// configured or first available emulator elsewhere.
pub fn open_terminal(root: &Path, terminal: &str) -> AppResult<()> {
    #[cfg(windows)]
    {
        let _ = terminal;
        if let Ok(wt) = which::which("wt") {
            let dir = root.display().to_string();
            return spawn(
                &wt,
                &["-d".to_string(), dir],
                root,
                "Windows Terminal couldn't be started.",
            );
        }
        let cmd = std::env::var_os("ComSpec")
            .map(PathBuf::from)
            .unwrap_or_else(|| "cmd.exe".into());
        spawn_console(&cmd, root)
    }
    #[cfg(not(windows))]
    {
        let (term, _) = crate::cli::find_terminal(terminal).ok_or_else(|| {
            AppError::new(
                ErrorKind::LaunchFailed,
                "No terminal emulator was found. Set one in Settings → Coding assistant.",
            )
        })?;
        spawn(&term, &[], root, "The terminal couldn't be started.")
    }
}

#[cfg(windows)]
fn spawn_console(program: &Path, cwd: &Path) -> AppResult<()> {
    use std::os::windows::process::CommandExt;
    const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;
    let mut child = Command::new(program)
        .current_dir(cwd)
        .creation_flags(CREATE_NEW_CONSOLE)
        .spawn()
        .map_err(|e| {
            AppError::new(ErrorKind::LaunchFailed, "The terminal couldn't be started.")
                .with_detail(e.to_string())
        })?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

fn spawn(program: &Path, args: &[String], cwd: &Path, failed: &str) -> AppResult<()> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let mut child = cmd.spawn().map_err(|e| {
        AppError::new(ErrorKind::LaunchFailed, failed)
            .with_detail(format!("{}: {e}", program.display()))
    })?;
    // Reap the process when it exits so it doesn't linger as a zombie.
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn line_arguments_per_editor() {
        let root = Path::new("/r");
        let f = Path::new("/r/src/a b.rs");
        assert_eq!(
            args_for(Some(Goto::Flag), true, root, Some((f, Some(7)))),
            ["/r", "--goto", "/r/src/a b.rs:7"]
        );
        assert_eq!(
            args_for(Some(Goto::Suffix), false, root, Some((f, Some(7)))),
            ["/r/src/a b.rs:7"]
        );
        assert_eq!(
            args_for(Some(Goto::LineFlag), false, root, Some((f, Some(7)))),
            ["--line", "7", "/r/src/a b.rs"]
        );
        assert_eq!(
            args_for(Some(Goto::Plus), false, root, Some((f, Some(7)))),
            ["+7", "/r/src/a b.rs"]
        );
        assert_eq!(
            args_for(Some(Goto::Flag), true, root, Some((f, None))),
            ["/r", "/r/src/a b.rs"]
        );
        // A custom editor gets the file only: its line syntax isn't known.
        assert_eq!(
            args_for(None, false, root, Some((f, Some(7)))),
            ["/r/src/a b.rs"]
        );
        assert_eq!(args_for(None, false, root, None), ["/r"]);
    }

    #[test]
    fn every_known_editor_is_named_once_and_can_be_found() {
        // A duplicate id would make Settings show two entries that behave differently, and an
        // empty `bins` would make an editor undetectable on Linux.
        let mut ids: Vec<&str> = KNOWN.iter().map(|k| k.id).collect();
        ids.sort_unstable();
        let count = ids.len();
        ids.dedup();
        assert_eq!(ids.len(), count, "two editors share an id");
        assert!(KNOWN.iter().all(|k| !k.bins.is_empty()));
    }

    #[test]
    fn notepad_plus_plus_takes_the_line_as_a_dash_n_flag() {
        let root = Path::new("/r");
        let f = Path::new("/r/notes.txt");
        assert_eq!(
            args_for(Some(Goto::DashN), false, root, Some((f, Some(7)))),
            ["-n7", "/r/notes.txt"]
        );
    }

    #[test]
    fn a_star_in_a_windows_path_expands_to_the_folders_that_are_there() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("IntelliJ IDEA 2026.1/bin")).unwrap();
        std::fs::create_dir_all(dir.path().join("PyCharm 2026.1/bin")).unwrap();
        std::fs::write(dir.path().join("not-a-folder.txt"), "x").unwrap();

        let found = expand_star(dir.path().join("*/bin/idea64.exe"));
        let names: Vec<String> = found
            .iter()
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .collect();

        assert_eq!(found.len(), 2, "{names:?}");
        assert!(
            names
                .iter()
                .any(|n| n.contains("IntelliJ IDEA 2026.1/bin/idea64.exe")),
            "{names:?}"
        );
        // A file where a folder was expected is not a candidate.
        assert!(
            !names.iter().any(|n| n.contains("not-a-folder")),
            "{names:?}"
        );
    }

    #[test]
    fn a_path_without_a_star_is_left_exactly_as_it_was() {
        let plain = PathBuf::from("C:/Program Files/Notepad++/notepad++.exe");
        assert_eq!(expand_star(plain.clone()), vec![plain]);
    }

    /// Not a test of anything: run it to see what GitPilot finds on the machine you are on.
    /// `cargo test --lib editors::tests::what_this_machine_has -- --ignored --nocapture`
    #[test]
    #[ignore = "prints what is installed here; nothing to assert"]
    fn what_this_machine_has() {
        for e in detect("") {
            println!("{:<18} {:<24} {}", e.id, e.name, e.path);
        }
    }

    #[test]
    fn antigravity_opens_a_file_at_a_line_like_the_rest_of_the_vs_code_family() {
        let k = KNOWN
            .iter()
            .find(|k| k.id == "antigravity")
            .expect("Antigravity is one of the known editors");

        assert_eq!(k.goto, Goto::Flag);
        assert!(k.with_folder, "it keeps the repository open as a workspace");
        assert!(k.bins.contains(&"antigravity"));
        // The CLI agent is a different program: finding it would open the wrong thing.
        assert!(!k.bins.contains(&"agy"));
        assert_eq!(
            args_for(
                Some(k.goto),
                k.with_folder,
                Path::new("/r"),
                Some((Path::new("/r/src/a.rs"), Some(12)))
            ),
            ["/r", "--goto", "/r/src/a.rs:12"]
        );
    }

    /// The two layouts, as they are on disk: Antigravity 2.38's hub (2026-12-17, this machine)
    /// and a VS Code-family editor.
    #[test]
    fn antigravitys_agent_hub_is_not_taken_for_the_editor() {
        let t = tempfile::tempdir().unwrap();
        let hub = t.path().join("Antigravity");
        std::fs::create_dir_all(hub.join("resources/bin")).unwrap();
        std::fs::write(hub.join("resources/app.asar"), "").unwrap();
        std::fs::write(hub.join("Antigravity.exe"), "").unwrap();
        assert!(is_agent_hub(&hub.join("Antigravity.exe")));

        let ide = t.path().join("Antigravity IDE");
        std::fs::create_dir_all(ide.join("resources/app")).unwrap();
        std::fs::create_dir_all(ide.join("bin")).unwrap();
        std::fs::write(ide.join("resources/app/product.json"), "{}").unwrap();
        // Some editors keep an asar beside the app folder; the product.json decides.
        std::fs::write(ide.join("resources/app.asar"), "").unwrap();
        std::fs::write(ide.join("Antigravity IDE.exe"), "").unwrap();
        std::fs::write(ide.join("bin/antigravity-ide"), "").unwrap();
        assert!(!is_agent_hub(&ide.join("Antigravity IDE.exe")));
        assert!(!is_agent_hub(&ide.join("bin/antigravity-ide")));

        let k = KNOWN.iter().find(|k| k.id == "antigravity").unwrap();
        // The new editor's own install folder is looked at first.
        assert_eq!(k.windows[0], "Programs/Antigravity IDE/Antigravity IDE.exe");
        assert_eq!(k.bins[0], "antigravity-ide");
    }

    #[test]
    fn documents_open_in_their_viewer_and_programs_never_do() {
        assert!(is_document("docs/Guide.PDF"));
        assert!(is_document("img/logo.png"));
        assert!(is_document("report.docx"));
        for not in [
            "run.sh",
            "setup.exe",
            "x.bat",
            "a.ps1",
            "main.rs",
            "page.html",
            "Makefile",
            "pdf",
        ] {
            assert!(!is_document(not), "{not}");
        }
    }

    #[test]
    fn custom_editor_must_exist() {
        let e = open("custom", "/definitely/not/here", Path::new("/"), None).unwrap_err();
        assert_eq!(e.kind, ErrorKind::LaunchFailed);
        assert!(detect("/definitely/not/here")
            .iter()
            .all(|e| e.id != "custom"));
    }
}
