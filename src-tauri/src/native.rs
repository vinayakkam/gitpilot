//! Installing Claude Code and OpenCode on Linux without Node.js.
//!
//! Both makers publish a ready-built program for Linux and a one-line installer that pipes a
//! downloaded script into a shell. GitPilot does not run that line on anyone's behalf (CLAUDE.md,
//! "extend.rs" rule 1), but it can do what those scripts do, step by step, in Rust, where each
//! step is visible and checked:
//!
//! - **Claude Code**: `downloads.claude.ai/claude-code-releases/latest` names the version, that
//!   version's `manifest.json` gives the SHA-256 of each platform's program, the program is
//!   downloaded and checked against it, and then the program's *own* `install` sets it up (in
//!   `~/.local/bin`) -- exactly the last step of the official script.
//! - **OpenCode**: `opencode.ai/update/api/latest/cli/npm` names the version and the package
//!   (`@opencode/cli`), the npm registry gives the per-platform package's tarball and its SHA-512
//!   (`dist.integrity`), and the one file that matters, `package/bin/opencode`, is taken out of
//!   it into `~/.opencode/bin` -- where the official script puts it, so OpenCode's own updater
//!   recognises the install. Nothing else in the tarball is ever written to disk.
//!
//! No sudo, no shell, no profile files edited: everything lands in the user's home. A download
//! that doesn't match its checksum is deleted and never run.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine;
use sha2::{Digest, Sha256, Sha512};

use crate::cli;
use crate::error::{AppError, AppResult, ErrorKind};
use crate::extend::{CodingTool, InstallReport};

/// Where Claude Code's builds are published.
pub const CLAUDE_BASE: &str = "https://downloads.claude.ai/claude-code-releases";
/// Which OpenCode is current, and under which package name.
pub const OPENCODE_LATEST: &str = "https://opencode.ai/update/api/latest/cli/npm";
/// Where OpenCode's per-platform packages are downloaded from.
pub const NPM_REGISTRY: &str = "https://registry.npmjs.org";

/// The package names OpenCode's update service may answer with. Anything else is refused, so the
/// service can't send GitPilot off to install some other package.
const OPENCODE_PACKAGES: &[&str] = &["@opencode/cli", "@opencode-ai/cli"];

/// No build of either tool is anywhere near this; a download that grows past it is stopped.
const MAX_DOWNLOAD: u64 = 1024 * 1024 * 1024;

/// Whether GitPilot installs the tools directly here. Linux only: Windows goes through npm (with
/// winget for Node.js), and macOS isn't a target.
pub fn available() -> bool {
    cfg!(target_os = "linux")
}

/// Where a direct install comes from, for the plan shown before it runs.
pub fn source(tool: CodingTool) -> &'static str {
    match tool {
        CodingTool::ClaudeCode => CLAUDE_BASE,
        CodingTool::OpenCode => NPM_REGISTRY,
    }
}

// ----------------------------------------------------------------------------------------------
// Reading what the makers publish. Pure functions, so every rule is tested without a network.
// ----------------------------------------------------------------------------------------------

/// What one download must hash to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Checksum {
    Sha256(String),
    Sha512(Vec<u8>),
}

/// One file to download, where from, and what it must turn out to be.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Artifact {
    pub version: String,
    pub url: String,
    pub checksum: Checksum,
    pub size: Option<u64>,
}

/// A version as the makers write it: `2.1.351`, `2.6.1`, `0.0.0-beta-17236`. Anything else --
/// an HTML error page from a captive portal, say -- is not a version and never reaches a URL.
pub fn parse_version(text: &str) -> Option<String> {
    let v = text.trim();
    let re = regex::Regex::new(r"^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$").ok()?;
    (v.len() <= 64 && re.is_match(v)).then(|| v.to_string())
}

/// Claude Code's platform name: `linux-x64`, `linux-arm64`, and `-musl` on Alpine and friends.
pub fn claude_platform(arch: &str, musl: bool) -> Option<String> {
    let a = match arch {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        _ => return None,
    };
    Some(format!("linux-{a}{}", if musl { "-musl" } else { "" }))
}

/// OpenCode's target: the same, plus `-baseline` for x86-64 processors without AVX2, which the
/// regular build needs (Bun, which it runs on, would stop with "Illegal instruction").
pub fn opencode_target(arch: &str, musl: bool, avx2: bool) -> Option<String> {
    let a = match arch {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        _ => return None,
    };
    let mut t = format!("linux-{a}");
    if a == "x64" && !avx2 {
        t.push_str("-baseline");
    }
    if musl {
        t.push_str("-musl");
    }
    Some(t)
}

/// The download for one platform, out of a Claude Code `manifest.json`.
pub fn claude_artifact(
    manifest: &serde_json::Value,
    version: &str,
    platform: &str,
) -> Result<Artifact, String> {
    let entry = &manifest["platforms"][platform];
    let checksum = entry["checksum"]
        .as_str()
        .filter(|c| c.len() == 64 && c.chars().all(|ch| ch.is_ascii_hexdigit()))
        .ok_or_else(|| format!("Claude Code {version} has no build for {platform}."))?;
    let binary = entry["binary"].as_str().unwrap_or("claude");
    if binary != "claude" {
        return Err(format!(
            "Claude Code's manifest names an unexpected program ({binary})."
        ));
    }
    Ok(Artifact {
        version: version.to_string(),
        url: format!("{CLAUDE_BASE}/{version}/{platform}/claude"),
        checksum: Checksum::Sha256(checksum.to_ascii_lowercase()),
        size: entry["size"].as_u64(),
    })
}

/// The version and package name out of OpenCode's update service.
pub fn opencode_latest(latest: &serde_json::Value) -> Result<(String, String), String> {
    let version = latest["version"]
        .as_str()
        .and_then(parse_version)
        .ok_or("OpenCode's update service didn't name a version.")?;
    let package = latest["metadata"]["package"]
        .as_str()
        .or_else(|| latest["package"].as_str())
        .unwrap_or("@opencode/cli");
    if !OPENCODE_PACKAGES.contains(&package) {
        return Err(format!(
            "OpenCode's update service named a package GitPilot doesn't know ({package})."
        ));
    }
    Ok((version, package.to_string()))
}

/// The registry URL that describes one platform's package at one version.
pub fn opencode_meta_url(package: &str, target: &str, version: &str) -> String {
    // `@opencode/cli` → `@opencode%2fcli-linux-x64`
    let scoped = format!("{package}-{target}").replacen('/', "%2f", 1);
    format!("{NPM_REGISTRY}/{scoped}/{version}")
}

/// The tarball and its SHA-512 out of a registry answer. The tarball must come from the registry
/// itself.
pub fn opencode_artifact(meta: &serde_json::Value) -> Result<Artifact, String> {
    let version = meta["version"]
        .as_str()
        .and_then(parse_version)
        .ok_or("The registry's answer has no version.")?;
    let url = meta["dist"]["tarball"]
        .as_str()
        .filter(|u| u.starts_with(&format!("{NPM_REGISTRY}/")))
        .ok_or("The registry's answer points somewhere other than the registry.")?;
    let sri = meta["dist"]["integrity"]
        .as_str()
        .and_then(|i| i.strip_prefix("sha512-"))
        .ok_or("The registry's answer has no SHA-512 to check the download against.")?;
    let digest = base64::engine::general_purpose::STANDARD
        .decode(sri)
        .ok()
        .filter(|d| d.len() == 64)
        .ok_or("The registry's checksum isn't a SHA-512.")?;
    Ok(Artifact {
        version,
        url: url.to_string(),
        checksum: Checksum::Sha512(digest),
        size: meta["dist"]["unpackedSize"].as_u64(),
    })
}

/// Takes `package/bin/opencode` (and nothing else) out of a gzipped npm tarball into `dest`.
pub fn extract_opencode(tgz: &Path, dest: &Path) -> Result<(), String> {
    let file = std::fs::File::open(tgz).map_err(|e| e.to_string())?;
    let mut archive = tar::Archive::new(flate2::read::GzDecoder::new(file));
    let entries = archive
        .entries()
        .map_err(|e| format!("The download isn't a readable archive: {e}"))?;
    for entry in entries {
        let mut entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path().map_err(|e| e.to_string())?.into_owned();
        if path == Path::new("package/bin/opencode") && entry.header().entry_type().is_file() {
            let tmp = dest.with_extension("part");
            let mut out = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
            out.flush().map_err(|e| e.to_string())?;
            drop(out);
            make_executable(&tmp)?;
            std::fs::rename(&tmp, dest).map_err(|e| e.to_string())?;
            return Ok(());
        }
    }
    Err("The download doesn't contain the opencode program.".to_string())
}

#[cfg(unix)]
fn make_executable(p: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(p, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())
}

#[cfg(not(unix))]
fn make_executable(_: &Path) -> Result<(), String> {
    Ok(())
}

/// Whether a hash matches what it must be.
pub fn matches(checksum: &Checksum, sha256: &[u8], sha512: &[u8]) -> bool {
    match checksum {
        Checksum::Sha256(hex) => {
            let got: String = sha256.iter().map(|b| format!("{b:02x}")).collect();
            got == *hex
        }
        Checksum::Sha512(want) => sha512 == want.as_slice(),
    }
}

// ----------------------------------------------------------------------------------------------
// This machine.
// ----------------------------------------------------------------------------------------------

fn is_musl() -> bool {
    [
        "/lib/libc.musl-x86_64.so.1",
        "/lib/libc.musl-aarch64.so.1",
        "/etc/alpine-release",
    ]
    .iter()
    .any(|p| Path::new(p).exists())
}

fn has_avx2() -> bool {
    std::fs::read_to_string("/proc/cpuinfo")
        .map(|c| c.split_whitespace().any(|w| w == "avx2"))
        // Can't tell: the regular build, as the official script does when it can't read flags.
        .unwrap_or(true)
}

/// Where each tool ends up, so the check after installing asks the copy just installed.
pub fn installed_at(tool: CodingTool) -> Option<PathBuf> {
    let home = cli::home()?;
    Some(match tool {
        CodingTool::ClaudeCode => home.join(".local").join("bin").join("claude"),
        CodingTool::OpenCode => home.join(".opencode").join("bin").join("opencode"),
    })
}

// ----------------------------------------------------------------------------------------------
// Doing it.
// ----------------------------------------------------------------------------------------------

fn client() -> AppResult<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent(concat!("GitPilot/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(20 * 60))
        .build()
        .map_err(|e| {
            AppError::internal("Couldn't create an HTTP client.").with_detail(e.to_string())
        })
}

fn step(
    what: impl Into<String>,
    ran: impl Into<String>,
    ok: bool,
    output: String,
) -> InstallReport {
    let mut r = crate::extend::report(&what.into(), Path::new(""), &[], ok, output);
    r.ran = ran.into();
    r
}

async fn get_text(client: &reqwest::Client, url: &str) -> Result<String, String> {
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("network error: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("{url} answered {}", resp.status()));
    }
    resp.text().await.map_err(|e| format!("network error: {e}"))
}

async fn get_json(client: &reqwest::Client, url: &str) -> Result<serde_json::Value, String> {
    let text = get_text(client, url).await?;
    serde_json::from_str(&text).map_err(|_| format!("{url} didn't answer with JSON."))
}

/// Downloads one artifact into `dest`, hashing as it goes, and deletes it again unless it is
/// exactly what the maker said it would be.
async fn download(
    client: &reqwest::Client,
    artifact: &Artifact,
    dest: &Path,
    label: &str,
    phase: &impl Fn(String),
) -> Result<(), String> {
    let mut resp = client
        .get(&artifact.url)
        .send()
        .await
        .map_err(|e| format!("network error: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("{} answered {}", artifact.url, resp.status()));
    }
    let total = resp.content_length();
    let mut file = std::fs::File::create(dest).map_err(|e| e.to_string())?;
    let (mut s256, mut s512) = (Sha256::new(), Sha512::new());
    let mut got: u64 = 0;
    let mut shown = 0;
    let result: Result<(), String> = async {
        while let Some(chunk) = resp
            .chunk()
            .await
            .map_err(|e| format!("network error: {e}"))?
        {
            got += chunk.len() as u64;
            if got > MAX_DOWNLOAD {
                return Err(
                    "The download is far bigger than it should be, so it was stopped.".into(),
                );
            }
            match artifact.checksum {
                Checksum::Sha256(_) => s256.update(&chunk),
                Checksum::Sha512(_) => s512.update(&chunk),
            }
            file.write_all(&chunk).map_err(|e| e.to_string())?;
            if let Some(t) = total.filter(|t| *t > 0) {
                let pct = (got * 100 / t).min(100);
                if pct >= shown + 5 {
                    shown = pct;
                    phase(format!(
                        "Downloading {label} {}… {pct}% of {} MB",
                        artifact.version,
                        t / 1_000_000
                    ));
                }
            }
        }
        file.flush().map_err(|e| e.to_string())
    }
    .await;
    drop(file);
    let ok = result.and_then(|_| {
        let (a, b) = (s256.finalize(), s512.finalize());
        if matches(&artifact.checksum, &a, &b) {
            Ok(())
        } else {
            Err("The download doesn't match the checksum its maker published, so it was deleted and not run.".into())
        }
    });
    if ok.is_err() {
        let _ = std::fs::remove_file(dest);
    }
    ok
}

/// A folder for downloads in the user's cache, emptied when the install is over.
fn download_dir() -> AppResult<tempfile::TempDir> {
    let base = dirs::cache_dir()
        .or_else(|| cli::home().map(|h| h.join(".cache")))
        .ok_or_else(|| {
            AppError::new(
                ErrorKind::PathNotFound,
                "GitPilot can't find your home folder.",
            )
        })?
        .join("gitpilot");
    std::fs::create_dir_all(&base).map_err(|e| {
        AppError::new(
            ErrorKind::PathNotFound,
            "GitPilot couldn't make a folder for the download.",
        )
        .with_detail(e.to_string())
    })?;
    tempfile::Builder::new()
        .prefix("download-")
        .tempdir_in(base)
        .map_err(|e| {
            AppError::new(
                ErrorKind::PathNotFound,
                "GitPilot couldn't make a folder for the download.",
            )
            .with_detail(e.to_string())
        })
}

/// Installs one tool from its maker's own build. Every step comes back as a report, failures
/// included, and the first failure stops it.
pub async fn install(tool: CodingTool, phase: impl Fn(String)) -> AppResult<Vec<InstallReport>> {
    if !available() {
        return Err(AppError::new(
            ErrorKind::InvalidInput,
            "Installing without Node.js is for Linux. Here GitPilot installs with npm.",
        ));
    }
    let arch = std::env::consts::ARCH;
    let client = client()?;
    let dir = download_dir()?;
    let mut steps = Vec::new();
    let label = tool.label();

    phase(format!("Finding the newest {label}…"));
    let artifact = match tool {
        CodingTool::ClaudeCode => {
            let platform = claude_platform(arch, is_musl()).ok_or_else(|| {
                AppError::new(
                    ErrorKind::InvalidInput,
                    format!("Claude Code isn't built for this processor ({arch})."),
                )
            })?;
            let latest = format!("{CLAUDE_BASE}/latest");
            let found = async {
                let v = get_text(&client, &latest).await?;
                let v = parse_version(&v).ok_or(
                    "downloads.claude.ai didn't answer with a version. It may not be reachable from here (or in your region).",
                )?;
                let manifest = get_json(&client, &format!("{CLAUDE_BASE}/{v}/manifest.json")).await?;
                claude_artifact(&manifest, &v, &platform)
            }
            .await;
            steps.push(step(
                format!("Find the newest {label} for {platform}"),
                format!("GET {latest}, then that version's manifest.json"),
                found.is_ok(),
                match &found {
                    Ok(a) => format!("Version {}, SHA-256 {}", a.version, short(&a.checksum)),
                    Err(e) => e.clone(),
                },
            ));
            found
        }
        CodingTool::OpenCode => {
            let target = opencode_target(arch, is_musl(), has_avx2()).ok_or_else(|| {
                AppError::new(
                    ErrorKind::InvalidInput,
                    format!("OpenCode isn't built for this processor ({arch})."),
                )
            })?;
            let found = async {
                let latest = get_json(&client, OPENCODE_LATEST).await?;
                let (v, package) = opencode_latest(&latest)?;
                let meta = get_json(&client, &opencode_meta_url(&package, &target, &v)).await?;
                opencode_artifact(&meta)
            }
            .await;
            steps.push(step(
                format!("Find the newest {label} for {target}"),
                format!("GET {OPENCODE_LATEST}, then the package's entry on {NPM_REGISTRY}"),
                found.is_ok(),
                match &found {
                    Ok(a) => format!("Version {}, SHA-512 {}", a.version, short(&a.checksum)),
                    Err(e) => e.clone(),
                },
            ));
            found
        }
    };
    let Ok(artifact) = artifact else {
        return Ok(steps);
    };

    let file = dir.path().join(match tool {
        CodingTool::ClaudeCode => "claude",
        CodingTool::OpenCode => "opencode.tgz",
    });
    phase(format!("Downloading {label} {}…", artifact.version));
    let got = download(&client, &artifact, &file, label, &phase).await;
    steps.push(step(
        format!(
            "Download {label} {} and check it is the maker's own",
            artifact.version
        ),
        format!("GET {}", artifact.url),
        got.is_ok(),
        match &got {
            Ok(()) => "Downloaded; the checksum matches.".to_string(),
            Err(e) => e.clone(),
        },
    ));
    if got.is_err() {
        return Ok(steps);
    }

    phase(format!("Installing {label}…"));
    let placed = match tool {
        CodingTool::ClaudeCode => {
            // The program sets itself up, as the last line of the official script has it do.
            let r = make_executable(&file);
            let (ok, output) = match r {
                Ok(()) => run_in(&file, &["install"], dir.path(), Duration::from_secs(300)).await,
                Err(e) => (false, e),
            };
            step(
                format!("Run {label}'s own installer, for your user"),
                format!("{} install", file.display()),
                ok,
                output,
            )
        }
        CodingTool::OpenCode => {
            let dest = installed_at(tool).ok_or_else(|| {
                AppError::new(
                    ErrorKind::PathNotFound,
                    "GitPilot can't find your home folder.",
                )
            })?;
            let r = dest
                .parent()
                .map(std::fs::create_dir_all)
                .transpose()
                .map_err(|e| e.to_string())
                .and_then(|_| extract_opencode(&file, &dest));
            step(
                format!("Put {label} in your home folder"),
                dest.display().to_string(),
                r.is_ok(),
                r.err().unwrap_or_else(|| "In place.".into()),
            )
        }
    };
    let ok = placed.ok;
    steps.push(placed);
    if !ok {
        return Ok(steps);
    }

    phase(format!("Checking {label} runs…"));
    let at = installed_at(tool).filter(|p| p.is_file());
    let version = match &at {
        Some(p) => version_of(p).await,
        None => None,
    };
    let on_path = which::which(tool.bin()).is_ok();
    steps.push(step(
        format!("Check {label} runs"),
        at.as_ref()
            .map(|p| format!("{} --version", p.display()))
            .unwrap_or_default(),
        version.is_some(),
        match (&version, &at) {
            (Some(v), Some(p)) if !on_path => format!(
                "{v}. GitPilot finds it where it is; to type “{}” in a terminal, add {} to your PATH.",
                tool.bin(),
                p.parent().map(|d| d.display().to_string()).unwrap_or_default()
            ),
            (Some(v), _) => v.clone(),
            (None, Some(_)) => format!("{label} is installed but didn't answer --version."),
            (None, None) => format!("{label}'s installer finished, but the program isn't where it should be."),
        },
    ));
    Ok(steps)
}

fn short(c: &Checksum) -> String {
    match c {
        Checksum::Sha256(h) => format!("{}…", &h[..12.min(h.len())]),
        Checksum::Sha512(d) => format!(
            "{}…",
            d.iter()
                .take(6)
                .map(|b| format!("{b:02x}"))
                .collect::<String>()
        ),
    }
}

async fn version_of(p: &Path) -> Option<String> {
    let (ok, out) = run_in(p, &["--version"], Path::new("."), Duration::from_secs(20)).await;
    let line = out.lines().next().unwrap_or_default().trim().to_string();
    (ok && !line.is_empty()).then_some(line)
}

/// One program, a fixed argument vector, no shell, nothing on stdin.
async fn run_in(program: &Path, args: &[&str], cwd: &Path, timeout: Duration) -> (bool, String) {
    let mut cmd = tokio::process::Command::new(program);
    cmd.args(args)
        .current_dir(cwd)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);
    match tokio::time::timeout(timeout, cmd.output()).await {
        Err(_) => (
            false,
            format!(
                "It was still running after {} minutes, so GitPilot stopped waiting.",
                timeout.as_secs() / 60
            ),
        ),
        Ok(Err(e)) => (false, format!("Couldn't start it: {e}")),
        Ok(Ok(out)) => {
            let text = [out.stdout, out.stderr]
                .iter()
                .map(|b| strip_ansi(&String::from_utf8_lossy(b)))
                .filter(|s| !s.trim().is_empty())
                .collect::<Vec<_>>()
                .join("\n");
            let lines: Vec<&str> = text.lines().collect();
            let tail = lines[lines.len().saturating_sub(14)..].join("\n");
            (out.status.success(), tail.trim().to_string())
        }
    }
}

/// Terminal colour codes out of a program's output, so the report reads as words.
pub fn strip_ansi(s: &str) -> String {
    let re = regex::Regex::new(r"\x1b\[[0-9;?]*[A-Za-z]").expect("static regex");
    re.replace_all(s, "").into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_version_is_a_version_and_an_error_page_is_not() {
        assert_eq!(parse_version("2.1.351\n").as_deref(), Some("2.1.351"));
        assert_eq!(
            parse_version("0.0.0-beta-17236").as_deref(),
            Some("0.0.0-beta-17236")
        );
        assert_eq!(parse_version("<html>blocked</html>"), None);
        assert_eq!(parse_version("2.1.351/../../etc"), None);
        assert_eq!(parse_version(""), None);
    }

    #[test]
    fn platform_names_match_what_the_makers_publish() {
        assert_eq!(
            claude_platform("x86_64", false).as_deref(),
            Some("linux-x64")
        );
        assert_eq!(
            claude_platform("aarch64", true).as_deref(),
            Some("linux-arm64-musl")
        );
        assert_eq!(claude_platform("riscv64", false), None);
        assert_eq!(
            opencode_target("x86_64", false, true).as_deref(),
            Some("linux-x64")
        );
        assert_eq!(
            opencode_target("x86_64", true, false).as_deref(),
            Some("linux-x64-baseline-musl")
        );
        // Baseline is an x86-64 thing only.
        assert_eq!(
            opencode_target("aarch64", false, false).as_deref(),
            Some("linux-arm64")
        );
    }

    /// The shape of the real 2.1.351 manifest (2026-12-17), cut down.
    #[test]
    fn the_claude_code_manifest_gives_the_url_and_the_sha256() {
        let manifest: serde_json::Value = serde_json::from_str(
            r#"{"version":"2.1.351","platforms":{
                "linux-x64":{"binary":"claude","checksum":"cfd667c3c11e5d8678bc2230a69553bd3941332fb163b201dca7187584440850","size":316924672},
                "linux-arm64":{"binary":"claude","checksum":"nothex"}}}"#,
        )
        .unwrap();
        let a = claude_artifact(&manifest, "2.1.351", "linux-x64").unwrap();
        assert_eq!(
            a.url,
            "https://downloads.claude.ai/claude-code-releases/2.1.351/linux-x64/claude"
        );
        assert_eq!(a.size, Some(316924672));
        assert!(matches!(a.checksum, Checksum::Sha256(ref h) if h.starts_with("cfd667")));
        // A checksum that isn't one, or a platform that isn't there, is refused.
        assert!(claude_artifact(&manifest, "2.1.351", "linux-arm64").is_err());
        assert!(claude_artifact(&manifest, "2.1.351", "linux-x64-musl").is_err());
    }

    /// The real answers from opencode.ai and the registry for 2.6.1 (2026-12-17), cut down.
    #[test]
    fn opencode_comes_from_its_own_package_on_the_registry_with_its_sha512() {
        let latest: serde_json::Value = serde_json::from_str(
            r#"{"channel":"latest","version":"2.6.1","metadata":{"package":"@opencode/cli"}}"#,
        )
        .unwrap();
        let (v, pkg) = opencode_latest(&latest).unwrap();
        assert_eq!((v.as_str(), pkg.as_str()), ("2.6.1", "@opencode/cli"));
        assert_eq!(
            opencode_meta_url(&pkg, "linux-x64", &v),
            "https://registry.npmjs.org/@opencode%2fcli-linux-x64/2.6.1"
        );
        let evil: serde_json::Value =
            serde_json::from_str(r#"{"version":"2.6.1","metadata":{"package":"left-pad"}}"#)
                .unwrap();
        assert!(opencode_latest(&evil).is_err());

        let meta: serde_json::Value = serde_json::from_str(
            r#"{"version":"2.6.1","dist":{
                "tarball":"https://registry.npmjs.org/@opencode/cli-linux-x64/-/cli-linux-x64-2.6.1.tgz",
                "integrity":"sha512-ipy8DEN77YndJ4so3LcuZK9KIUYA/k4SUEF7eGW0Yt8hhiPlR0TZMz7E4UOnl49uYf+3VEoMwf+zZ7a9sz/aOQ=="}}"#,
        )
        .unwrap();
        let a = opencode_artifact(&meta).unwrap();
        assert!(a.url.ends_with("cli-linux-x64-2.6.1.tgz"));
        assert!(matches!(a.checksum, Checksum::Sha512(ref d) if d.len() == 64));

        let elsewhere: serde_json::Value = serde_json::from_str(
            r#"{"version":"2.6.1","dist":{"tarball":"https://evil.example/x.tgz","integrity":"sha512-ipy8DEN77YndJ4so3LcuZK9KIUYA/k4SUEF7eGW0Yt8hhiPlR0TZMz7E4UOnl49uYf+3VEoMwf+zZ7a9sz/aOQ=="}}"#,
        )
        .unwrap();
        assert!(opencode_artifact(&elsewhere).is_err());
        let sha1_only: serde_json::Value = serde_json::from_str(
            r#"{"version":"2.6.1","dist":{"tarball":"https://registry.npmjs.org/a/-/a.tgz","shasum":"af85"}}"#,
        )
        .unwrap();
        assert!(opencode_artifact(&sha1_only).is_err());
    }

    #[test]
    fn a_checksum_is_compared_whole() {
        let data = b"hello";
        let a = Sha256::digest(data);
        let b = Sha512::digest(data);
        let hex: String = a.iter().map(|x| format!("{x:02x}")).collect();
        assert!(matches(&Checksum::Sha256(hex.clone()), &a, &b));
        assert!(!matches(&Checksum::Sha256(hex.replace('2', "3")), &a, &b));
        assert!(matches(&Checksum::Sha512(b.to_vec()), &a, &b));
        assert!(!matches(&Checksum::Sha512(vec![0; 64]), &a, &b));
    }

    fn tarball(entries: &[(&str, &[u8])]) -> tempfile::NamedTempFile {
        let f = tempfile::NamedTempFile::new().unwrap();
        let gz = flate2::write::GzEncoder::new(f.reopen().unwrap(), flate2::Compression::fast());
        let mut tar = tar::Builder::new(gz);
        for (path, body) in entries {
            let mut h = tar::Header::new_gnu();
            h.set_size(body.len() as u64);
            h.set_mode(0o644);
            h.set_cksum();
            tar.append_data(&mut h, path, *body).unwrap();
        }
        tar.into_inner().unwrap().finish().unwrap();
        f
    }

    #[test]
    fn only_the_program_is_taken_out_of_the_tarball() {
        let tgz = tarball(&[
            ("package/package.json", b"{}"),
            ("package/README.md", b"read me"),
            ("package/bin/opencode", b"\x7fELF fake"),
        ]);
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("opencode");
        extract_opencode(tgz.path(), &dest).unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), b"\x7fELF fake");
        // Nothing else was written beside it.
        let names: Vec<_> = std::fs::read_dir(dir.path()).unwrap().collect();
        assert_eq!(names.len(), 1);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&dest).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o755);
        }
    }

    #[test]
    fn a_tarball_without_the_program_is_an_error_not_a_guess() {
        // Close is not enough: only `package/bin/opencode` itself is taken.
        let tgz = tarball(&[
            ("opencode", b"x"),
            ("package/bin/opencode2", b"y"),
            ("other/package/bin/opencode", b"z"),
        ]);
        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("opencode");
        assert!(extract_opencode(tgz.path(), &dest).is_err());
        assert!(!dest.exists());
    }

    #[test]
    fn colour_codes_are_taken_out_of_reports() {
        assert_eq!(
            strip_ansi("\x1b[32m✔\x1b[0m Claude Code installed\x1b[?25h"),
            "✔ Claude Code installed"
        );
    }

    /// The whole thing against the real servers, OpenCode only (the smaller download), into a
    /// throwaway home. Opt in: `cargo test -- --ignored native_opencode_end_to_end`.
    #[tokio::test]
    #[ignore]
    async fn native_opencode_end_to_end() {
        let client = client().unwrap();
        let latest = get_json(&client, OPENCODE_LATEST).await.unwrap();
        let (v, package) = opencode_latest(&latest).unwrap();
        let target = opencode_target("x86_64", false, true).unwrap();
        let meta = get_json(&client, &opencode_meta_url(&package, &target, &v))
            .await
            .unwrap();
        let a = opencode_artifact(&meta).unwrap();
        let dir = tempfile::tempdir().unwrap();
        let tgz = dir.path().join("opencode.tgz");
        download(&client, &a, &tgz, "OpenCode", &|p| eprintln!("{p}"))
            .await
            .unwrap();
        let dest = dir.path().join("opencode");
        extract_opencode(&tgz, &dest).unwrap();
        assert!(std::fs::metadata(&dest).unwrap().len() > 1_000_000);

        // A wrong checksum deletes the download.
        let mut wrong = a.clone();
        wrong.checksum = Checksum::Sha512(vec![0; 64]);
        let bad = dir.path().join("bad.tgz");
        assert!(download(&client, &wrong, &bad, "OpenCode", &|_| {})
            .await
            .is_err());
        assert!(!bad.exists());
    }
}
