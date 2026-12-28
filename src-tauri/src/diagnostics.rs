//! Copy diagnostics, and export/import settings (0.9.0).
//!
//! Diagnostics are a plain-text report for a bug report: versions, the platform, a summary of the
//! settings and the last errors the app showed. Everything in it goes through [`scrub`], which
//! removes credentials (`redact_text`) and the home folder, so it can be pasted publicly. It
//! never contains a key, a token, a commit message, a file's content or a repository path.
//!
//! An exported settings file holds preferences only. It leaves out what belongs to this computer
//! alone: paired phones and computers (their keys are in this computer's keychain, so they would
//! be useless elsewhere), program paths, and the last repository. Keys and tokens are never in
//! settings at all. Importing keeps those parts of the current settings.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::{AppError, AppResult, ErrorKind};
use crate::git::redact::redact_text;
use crate::settings::Settings;

/// The marker at the top of an exported file.
const FORMAT: &str = "gitpilot-settings";
const FORMAT_VERSION: u32 = 1;
/// Settings files are a few KiB; anything this big is not one.
pub const MAX_IMPORT_BYTES: u64 = 1024 * 1024;
/// How many recent errors a report carries, and how much of each one's detail.
pub const MAX_ERRORS: usize = 20;
const MAX_DETAIL: usize = 1500;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Exported {
    format: String,
    format_version: u32,
    exported_by: String,
    settings: serde_json::Value,
}

/// What an export leaves out, with the import keeping the current values.
fn without_machine_parts(mut s: Settings) -> Settings {
    let d = Settings::default();
    s.remote = d.remote;
    s.last_repo_id = None;
    s.git_path = String::new();
    s.claude_code.path = String::new();
    s.opencode.path = String::new();
    s.tools.editor_path = String::new();
    s
}

/// The text of an exported settings file.
pub fn export_text(s: &Settings, version: &str) -> AppResult<String> {
    let settings = serde_json::to_value(without_machine_parts(s.clone())).map_err(|e| {
        AppError::new(ErrorKind::Settings, "Settings couldn't be exported.")
            .with_detail(e.to_string())
    })?;
    let out = Exported {
        format: FORMAT.into(),
        format_version: FORMAT_VERSION,
        exported_by: version.into(),
        settings,
    };
    serde_json::to_string_pretty(&out).map_err(|e| {
        AppError::new(ErrorKind::Settings, "Settings couldn't be exported.")
            .with_detail(e.to_string())
    })
}

/// Reads an exported file (or a plain `settings.json`) and merges it over `current`: preferences
/// from the file, this computer's own parts from `current`. The result is migrated and validated.
pub fn import_text(text: &str, current: &Settings) -> AppResult<Settings> {
    let not_ours = || AppError::invalid("This isn't a GitPilot settings file.");
    let value: serde_json::Value = serde_json::from_str(text).map_err(|_| not_ours())?;
    let obj = value.as_object().ok_or_else(not_ours)?;
    let inner = if obj.get("format").and_then(|f| f.as_str()) == Some(FORMAT) {
        let v = obj
            .get("formatVersion")
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        if v > u64::from(FORMAT_VERSION) {
            return Err(AppError::invalid(
                "These settings were exported by a newer GitPilot. Update GitPilot, then import them.",
            ));
        }
        obj.get("settings").cloned().ok_or_else(not_ours)?
    } else if obj.contains_key("settingsVersion") {
        // A settings.json copied from another computer.
        value.clone()
    } else {
        return Err(not_ours());
    };
    let mut s: Settings = serde_json::from_value(inner).map_err(|e| {
        AppError::invalid("Some of these settings couldn't be read, so nothing was changed.")
            .with_detail(e.to_string())
    })?;
    s.migrate();
    s.remote = current.remote.clone();
    s.last_repo_id = current.last_repo_id;
    s.git_path = current.git_path.clone();
    s.claude_code.path = current.claude_code.path.clone();
    s.opencode.path = current.opencode.path.clone();
    s.tools.editor_path = current.tools.editor_path.clone();
    s.validate()?;
    Ok(s)
}

/// `gitpilot-settings-<date>.json` in `dir`, numbered if that name is taken.
pub fn export_path(dir: &std::path::Path, date: &str) -> std::path::PathBuf {
    let first = dir.join(format!("gitpilot-settings-{date}.json"));
    if !first.exists() {
        return first;
    }
    (2..1000)
        .map(|n| dir.join(format!("gitpilot-settings-{date}-{n}.json")))
        .find(|p| !p.exists())
        .unwrap_or(first)
}

/// Today's date (UTC) as `YYYY-MM-DD`, without a date library.
pub fn today() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    date_of(secs)
}

fn date_of(unix_secs: i64) -> String {
    // Howard Hinnant's days-to-civil.
    let z = unix_secs.div_euclid(86_400) + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

/// One error the app showed, as the frontend kept it.
#[derive(Debug, Clone, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RecentError {
    /// When it was shown, ms since the epoch.
    #[ts(type = "number")]
    pub at: i64,
    /// The toast's title ("Push failed").
    pub title: String,
    pub kind: Option<String>,
    pub message: Option<String>,
    pub detail: Option<String>,
}

/// Facts about this installation, gathered by the command.
pub struct Facts {
    pub version: String,
    pub install_kind: String,
    pub os: String,
    pub arch: String,
    pub os_version: Option<String>,
    pub desktop: Option<String>,
    pub git_version: Option<String>,
    pub git_error: Option<String>,
    pub repos: usize,
    pub home: Option<String>,
}

/// Removes credentials and the home folder from `text`.
pub fn scrub(text: &str, home: Option<&str>) -> String {
    let t = redact_text(text);
    match home {
        Some(h) if h.len() > 1 => {
            let t = t.replace(h, "~");
            // Windows paths also show up with forward slashes.
            let fwd = h.replace('\\', "/");
            if fwd != h {
                t.replace(&fwd, "~")
            } else {
                t
            }
        }
        _ => t,
    }
}

fn cut(s: &str, max: usize) -> String {
    if s.len() <= max {
        return s.to_string();
    }
    let mut end = max;
    while !s.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}… ({} more bytes)", &s[..end], s.len() - end)
}

/// The report, ready for the clipboard.
pub fn report(f: &Facts, s: &Settings, errors: &[RecentError]) -> String {
    use std::fmt::Write;
    let mut o = String::new();
    let on = |b: bool| if b { "on" } else { "off" };
    let _ = writeln!(o, "GitPilot diagnostics");
    let _ = writeln!(o, "====================");
    let _ = writeln!(o, "GitPilot: {} ({})", f.version, f.install_kind);
    let _ = writeln!(
        o,
        "System: {} {}{}",
        f.os,
        f.arch,
        f.os_version
            .as_deref()
            .map(|v| format!(" — {v}"))
            .unwrap_or_default()
    );
    if let Some(d) = &f.desktop {
        let _ = writeln!(o, "Desktop: {d}");
    }
    match (&f.git_version, &f.git_error) {
        (Some(v), _) => {
            let _ = writeln!(
                o,
                "Git: {v}{}",
                if s.git_path.is_empty() {
                    ""
                } else {
                    " (custom path)"
                }
            );
        }
        (None, Some(e)) => {
            let _ = writeln!(o, "Git: not working — {e}");
        }
        (None, None) => {
            let _ = writeln!(o, "Git: not found");
        }
    }
    let _ = writeln!(o, "Repositories registered: {}", f.repos);
    let _ = writeln!(o);
    let _ = writeln!(o, "Settings");
    let _ = writeln!(o, "--------");
    let _ = writeln!(
        o,
        "Theme: {:?}, accent {}, density {:?}",
        s.theme, s.accent, s.density
    );
    let _ = writeln!(
        o,
        "Pull: {:?}; auto-refresh {}; background fetch {}",
        s.pull_strategy,
        on(s.auto_refresh),
        match s.auto_fetch_seconds {
            0 => "off".to_string(),
            n => format!("every {n} s"),
        }
    );
    let _ = writeln!(
        o,
        "AI: {}{}",
        on(s.ai.enabled),
        if s.ai.enabled {
            format!(" ({:?}, {})", s.ai.provider, s.ai.model)
        } else {
            String::new()
        }
    );
    let _ = writeln!(o, "Assistant: {:?}", s.assistant_tool);
    let _ = writeln!(
        o,
        "GitHub sign-in for HTTPS: {}",
        on(s.github.use_for_https)
    );
    let _ = writeln!(
        o,
        "Remote control: {} ({} phone(s), {} computer(s))",
        on(s.remote.enabled),
        s.remote.devices.len(),
        s.remote.computers.len()
    );
    let _ = writeln!(
        o,
        "Updates: check {}, pre-releases {}",
        on(s.check_for_updates),
        on(s.prerelease_updates)
    );
    let _ = writeln!(
        o,
        "Fun mode {}, token burner {}",
        on(s.fun_mode),
        on(s.token_burner)
    );
    let _ = writeln!(o);
    let _ = writeln!(o, "Recent errors");
    let _ = writeln!(o, "-------------");
    if errors.is_empty() {
        let _ = writeln!(o, "None since GitPilot started.");
    }
    let skip = errors.len().saturating_sub(MAX_ERRORS);
    for e in errors.iter().skip(skip) {
        let when = date_time_of(e.at / 1000);
        let _ = writeln!(o, "[{when}] {}", e.title);
        if let Some(k) = &e.kind {
            let _ = writeln!(o, "  kind: {k}");
        }
        if let Some(m) = &e.message {
            let _ = writeln!(o, "  {}", cut(m, 500));
        }
        if let Some(d) = e.detail.as_deref().filter(|d| !d.trim().is_empty()) {
            for line in cut(d.trim(), MAX_DETAIL).lines() {
                let _ = writeln!(o, "  | {line}");
            }
        }
    }
    scrub(&o, f.home.as_deref())
}

fn date_time_of(unix_secs: i64) -> String {
    let t = unix_secs.rem_euclid(86_400);
    format!(
        "{} {:02}:{:02}:{:02} UTC",
        date_of(unix_secs),
        t / 3600,
        t % 3600 / 60,
        t % 60
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::{RemoteDevice, Theme};

    #[test]
    fn dates_are_civil() {
        assert_eq!(date_of(0), "1970-01-01");
        assert_eq!(date_of(951_782_400), "2000-02-29");
        assert_eq!(date_of(1_798_416_000), "2026-12-28");
        assert_eq!(
            date_time_of(1_798_416_000 + 3661),
            "2026-12-28 01:01:01 UTC"
        );
    }

    fn mine() -> Settings {
        let mut s = Settings {
            theme: Theme::Dark,
            accent: "green".into(),
            git_path: "/opt/git/bin/git".into(),
            last_repo_id: Some(4),
            ..Settings::default()
        };
        s.remote.enabled = true;
        s.remote.devices.push(RemoteDevice {
            id: "phone-1".into(),
            ..RemoteDevice::default()
        });
        s
    }

    #[test]
    fn an_export_keeps_preferences_and_leaves_this_computer_out() {
        let text = export_text(&mine(), "0.9.0").unwrap();
        assert!(text.contains("\"format\": \"gitpilot-settings\""));
        assert!(text.contains("\"accent\": \"green\""));
        assert!(!text.contains("phone-1"));
        assert!(!text.contains("/opt/git"));
        assert!(!text.contains("\"lastRepoId\": 4"));
    }

    #[test]
    fn an_import_takes_the_preferences_and_keeps_this_computers_own_parts() {
        let exported = export_text(&mine(), "0.9.0").unwrap();
        let mut here = Settings {
            git_path: "C:\\Git\\cmd\\git.exe".into(),
            ..Settings::default()
        };
        here.remote.devices.push(RemoteDevice {
            id: "this-pc-phone".into(),
            name: "Pixel".into(),
            channel_id: "ch".into(),
            ..RemoteDevice::default()
        });
        let s = import_text(&exported, &here).unwrap();
        assert_eq!(s.theme, Theme::Dark);
        assert_eq!(s.accent, "green");
        assert_eq!(s.git_path, "C:\\Git\\cmd\\git.exe");
        assert_eq!(s.remote.devices[0].id, "this-pc-phone");
        assert!(!s.remote.enabled);
        assert_eq!(s.last_repo_id, None);
    }

    #[test]
    fn a_plain_settings_json_imports_too_but_other_files_do_not() {
        let plain = serde_json::to_string(&mine()).unwrap();
        assert_eq!(
            import_text(&plain, &Settings::default()).unwrap().accent,
            "green"
        );
        for bad in ["", "[]", "{\"name\":\"package\"}", "not json"] {
            let e = import_text(bad, &Settings::default()).unwrap_err();
            assert!(
                e.message.contains("isn't a GitPilot settings file"),
                "{bad}: {}",
                e.message
            );
        }
        let newer = r#"{"format":"gitpilot-settings","formatVersion":99,"settings":{}}"#;
        assert!(import_text(newer, &Settings::default())
            .unwrap_err()
            .message
            .contains("newer"));
    }

    #[test]
    fn an_invalid_value_imports_nothing() {
        let bad = r##"{"format":"gitpilot-settings","formatVersion":1,"settings":{"settingsVersion":3,"autoFetchSeconds":7}}"##;
        assert!(import_text(bad, &Settings::default()).is_err());
    }

    #[test]
    fn the_report_has_no_secrets_and_no_home_folder() {
        let facts = Facts {
            version: "0.9.0".into(),
            install_kind: "appimage".into(),
            os: "linux".into(),
            arch: "x86_64".into(),
            os_version: Some("Linux 24.04 Ubuntu".into()),
            desktop: Some("KDE (wayland)".into()),
            git_version: Some("2.43.0".into()),
            git_error: None,
            repos: 3,
            home: Some("/home/someone".into()),
        };
        let errors = vec![RecentError {
            at: 1_798_416_000_000,
            title: "Push failed".into(),
            kind: Some("authFailed".into()),
            message: Some("GitHub refused the sign-in.".into()),
            detail: Some("fatal: https://user:hunter2@github.com/x.git in /home/someone/code/x\nAuthorization: Bearer abc.def".into()),
        }];
        let r = report(&facts, &Settings::default(), &errors);
        assert!(r.contains("GitPilot: 0.9.0 (appimage)"));
        assert!(r.contains("Push failed"));
        assert!(r.contains("~/code/x"));
        assert!(!r.contains("hunter2"), "{r}");
        assert!(!r.contains("abc.def"), "{r}");
        assert!(!r.contains("/home/someone"), "{r}");
    }

    #[test]
    fn only_the_last_errors_are_kept_and_long_details_are_cut() {
        let e = |i: i64| RecentError {
            at: i * 1000,
            title: format!("Error {i}"),
            kind: None,
            message: None,
            detail: Some("x".repeat(5000)),
        };
        let errors: Vec<_> = (0..30).map(e).collect();
        let facts = Facts {
            version: "0.9.0".into(),
            install_kind: "dev".into(),
            os: "linux".into(),
            arch: "x86_64".into(),
            os_version: None,
            desktop: None,
            git_version: None,
            git_error: None,
            repos: 0,
            home: None,
        };
        let r = report(&facts, &Settings::default(), &errors);
        assert!(!r.contains("Error 9\n"));
        assert!(r.contains("Error 10\n") && r.contains("Error 29\n"));
        assert!(r.contains("more bytes"));
        assert!(r.contains("Git: not found"));
    }
}
