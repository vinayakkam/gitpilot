//! How this copy of GitPilot was installed, and whether it can update itself.

use crate::error::{AppError, AppResult};
use serde::Serialize;
use tauri::utils::config::BundleType;
use tauri::AppHandle;
use tauri_plugin_updater::UpdaterExt;
use ts_rs::TS;

/// Written by the Arch/CachyOS package. Such installs are managed by pacman, so updates are
/// installed through pacman (`install_pacman`) instead of the updater's own installer.
pub const PACKAGE_MANAGER_MARKER: &str = "/usr/share/gitpilot/package-manager";

/// The `latest.json` platform key of the signed Arch package.
pub const PACMAN_TARGET: &str = "linux-x86_64-pacman";

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct UpdateSupport {
    /// GitPilot can download and install updates itself.
    pub can_install: bool,
    /// "nsis", "msi", "appimage", "deb", "pacman" or "dev".
    pub install_kind: String,
    /// Shown when updates must be installed some other way.
    pub note: Option<String>,
}

pub fn support() -> UpdateSupport {
    if let Ok(pm) = std::fs::read_to_string(PACKAGE_MANAGER_MARKER) {
        let pm = pm.trim().to_string();
        let pacman = pm == "pacman";
        return UpdateSupport {
            can_install: pacman,
            note: Some(if pacman {
                "Installing an update asks for your password, because pacman needs administrator rights.".to_string()
            } else {
                format!("GitPilot was installed with {pm}. Download the new package from the release page and install it with {pm}.")
            }),
            install_kind: pm,
        };
    }
    let kind = match tauri::utils::platform::bundle_type() {
        Some(BundleType::Nsis) => "nsis",
        Some(BundleType::Msi) => "msi",
        Some(BundleType::AppImage) => "appimage",
        Some(BundleType::Deb) => "deb",
        Some(BundleType::Rpm) => "rpm",
        _ => "dev",
    };
    let note = match kind {
        "dev" => Some("This is a development build, so it can't update itself.".to_string()),
        "deb" | "rpm" => Some("Installing an update asks for your password, because system packages need administrator rights.".to_string()),
        _ => None,
    };
    UpdateSupport {
        can_install: kind != "dev",
        install_kind: kind.to_string(),
        note,
    }
}

/// Downloads the signed Arch package of the newest release, checks its signature and installs
/// it with `pkexec pacman -U`. Returns the installed version.
pub async fn install_pacman(
    app: &AppHandle,
    mut on_progress: impl FnMut(u64, Option<u64>),
) -> AppResult<String> {
    let failed = |e: tauri_plugin_updater::Error| {
        AppError::internal("The update couldn't be downloaded. GitPilot is unchanged.")
            .with_detail(e.to_string())
    };
    let update = app
        .updater_builder()
        .target(PACMAN_TARGET)
        .build()
        .map_err(failed)?
        .check()
        .await
        .map_err(failed)?
        .ok_or_else(|| AppError::invalid("There's no newer Arch package to install."))?;
    let mut done = 0u64;
    // `download` verifies the minisign signature before returning the bytes.
    let bytes = update
        .download(
            |chunk, total| {
                done += chunk as u64;
                on_progress(done, total);
            },
            || {},
        )
        .await
        .map_err(failed)?;

    let dir = tempfile::Builder::new()
        .prefix("gitpilot-update")
        .tempdir()?;
    let pkg = dir.path().join(package_file_name(&update.version));
    tokio::fs::write(&pkg, &bytes).await?;
    let out = tokio::process::Command::new("pkexec")
        .args(["pacman", "-U", "--noconfirm", "--needed"])
        .arg(&pkg)
        .stdin(std::process::Stdio::null())
        .output()
        .await;
    let out = match out {
        Ok(o) => o,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Err(AppError::invalid(
                "pkexec isn't installed, so GitPilot can't ask for your password. Install polkit, or download the package from the release page and run: sudo pacman -U <file>",
            ))
        }
        Err(e) => return Err(e.into()),
    };
    match out.status.code() {
        Some(0) => Ok(update.version),
        // pkexec: 126 = the password prompt was dismissed, 127 = not authorized.
        Some(126) | Some(127) => Err(AppError::invalid(
            "The update wasn't installed because the password prompt was cancelled or refused. GitPilot is unchanged.",
        )),
        _ => Err(AppError::internal("pacman couldn't install the update. GitPilot is unchanged.")
            .with_detail(String::from_utf8_lossy(&out.stderr).into_owned())),
    }
}

/// pacman reads the compression from the file name, so keep the real package name.
fn package_file_name(version: &str) -> String {
    let safe: String = version
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | '+'))
        .collect();
    format!("gitpilot-bin-{safe}-x86_64.pkg.tar.zst")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn package_file_name_keeps_only_safe_characters() {
        assert_eq!(
            package_file_name("0.5.0"),
            "gitpilot-bin-0.5.0-x86_64.pkg.tar.zst"
        );
        assert_eq!(
            package_file_name("0.5.0/../x"),
            "gitpilot-bin-0.5.0..x-x86_64.pkg.tar.zst"
        );
    }
}

// ---------- Going back to an earlier version ----------
//
// The updater only ever moves forward, and that is the right default. But a release can turn out
// to be worse for one person than the one before it -- a bug GitPilot's own tests did not catch,
// an editor it no longer finds, a machine it is slower on -- and telling that person "the only
// way back is to go and hunt through GitHub" is not good enough. So GitPilot lists what has been
// published and hands over the right file for the way this copy was installed.
//
// It does not install it. Putting an older build over a newer one is the installer's job on every
// platform GitPilot supports, and doing it behind the user's back would mean running a downloaded
// installer with no one watching. Downloading the right file and saying what to do with it is the
// honest half, and it is the half that is actually tedious by hand.

/// Where releases are published. The updater endpoint in `tauri.conf.json` points at the same
/// repository; if that ever moves, both have to move together.
pub const RELEASES_REPO: &str = "vinayakkam/gitpilot";

/// How many releases back to offer. Older than this and a person is better off on the releases
/// page, which this links to anyway.
const MAX_RELEASES: usize = 15;

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PastRelease {
    /// "0.7.3" -- the tag without its leading v, so it can be compared with `package_info`.
    pub version: String,
    pub tag: String,
    pub name: String,
    /// ISO 8601, as GitHub gives it; `None` for a release that was never published.
    pub published_at: Option<String>,
    pub prerelease: bool,
    /// The file to download for the way this copy of GitPilot was installed.
    pub asset_url: Option<String>,
    pub asset_name: Option<String>,
    #[ts(type = "number | null")]
    pub asset_size: Option<u64>,
    /// The release's own page, for the notes and for every other file.
    pub page_url: String,
    /// This is the version running now.
    pub current: bool,
    /// It is newer than the running version: going to it is an upgrade, not a step back.
    pub newer: bool,
}

/// The end of the file name that belongs to this kind of install.
fn asset_suffix(install_kind: &str) -> Option<&'static str> {
    match install_kind {
        "nsis" => Some("-setup.exe"),
        "msi" => Some(".msi"),
        "appimage" => Some(".AppImage"),
        "deb" => Some(".deb"),
        "rpm" => Some(".rpm"),
        "pacman" => Some(".pkg.tar.zst"),
        // A development build has nothing to download, and an unknown kind must not guess.
        _ => None,
    }
}

/// Picks the file for this install out of a release's assets.
fn pick_asset<'a>(
    assets: &'a [serde_json::Value],
    install_kind: &str,
) -> Option<(&'a str, &'a str, u64)> {
    let suffix = asset_suffix(install_kind)?;
    assets.iter().find_map(|a| {
        let name = a.get("name")?.as_str()?;
        // ".msi" must not match the ".msi.sig" beside it.
        if !name.ends_with(suffix) {
            return None;
        }
        let url = a.get("browser_download_url")?.as_str()?;
        let size = a.get("size").and_then(|s| s.as_u64()).unwrap_or(0);
        Some((name, url, size))
    })
}

/// Turns GitHub's releases JSON into the versions this computer could go back to.
pub fn parse_releases(
    raw: &[serde_json::Value],
    install_kind: &str,
    running: &str,
) -> Vec<PastRelease> {
    raw.iter()
        .filter(|r| !r.get("draft").and_then(|d| d.as_bool()).unwrap_or(false))
        .filter_map(|r| {
            let tag = r.get("tag_name")?.as_str()?.to_string();
            let version = tag.trim_start_matches('v').to_string();
            let empty = Vec::new();
            let assets = r.get("assets").and_then(|a| a.as_array()).unwrap_or(&empty);
            let picked = pick_asset(assets, install_kind);
            Some(PastRelease {
                current: version == running,
                name: r
                    .get("name")
                    .and_then(|n| n.as_str())
                    .filter(|n| !n.is_empty())
                    .unwrap_or(&tag)
                    .to_string(),
                published_at: r
                    .get("published_at")
                    .and_then(|p| p.as_str())
                    .map(str::to_string),
                prerelease: r
                    .get("prerelease")
                    .and_then(|p| p.as_bool())
                    .unwrap_or(false),
                asset_name: picked.map(|(n, _, _)| n.to_string()),
                asset_url: picked.map(|(_, u, _)| u.to_string()),
                asset_size: picked.map(|(_, _, s)| s),
                page_url: r
                    .get("html_url")
                    .and_then(|u| u.as_str())
                    .unwrap_or("")
                    .to_string(),
                newer: newer_than(&version, running),
                version,
                tag,
            })
        })
        .take(MAX_RELEASES)
        .collect()
}

/// Compares two versions the way releases are numbered here: `0.9.0` is newer than `0.8.12`,
/// and a pre-release is older than the release it leads to (`0.9.0-beta.1` < `0.9.0`).
///
/// Written out rather than pulled in: the only versions it ever sees are GitPilot's own tags,
/// and a dependency for `a.b.c` plus an optional suffix is not worth the supply chain.
pub fn newer_than(candidate: &str, running: &str) -> bool {
    compare_versions(candidate, running) == std::cmp::Ordering::Greater
}

/// Orders two versions the way semver does: numbers by number, then a release above its own
/// pre-releases, then pre-releases by their dot-separated parts (`-2` above `-1`, `beta.10`
/// above `beta.2`, a number below a word). Build metadata (`+…`) is ignored.
pub fn compare_versions(a: &str, b: &str) -> std::cmp::Ordering {
    use std::cmp::Ordering;
    fn parts(v: &str) -> (Vec<u32>, Option<&str>) {
        let v = v.trim().trim_start_matches('v');
        let v = v.split_once('+').map_or(v, |(c, _)| c);
        let (core, pre) = match v.split_once('-') {
            Some((c, p)) if !p.is_empty() => (c, Some(p)),
            Some((c, _)) => (c, None),
            None => (v, None),
        };
        let nums = core
            .split('.')
            .map(|p| p.trim().parse::<u32>().unwrap_or(0))
            .collect();
        (nums, pre)
    }
    let (an, ap) = parts(a);
    let (bn, bp) = parts(b);
    for i in 0..an.len().max(bn.len()) {
        let o = an
            .get(i)
            .copied()
            .unwrap_or(0)
            .cmp(&bn.get(i).copied().unwrap_or(0));
        if o != Ordering::Equal {
            return o;
        }
    }
    match (ap, bp) {
        (None, None) => Ordering::Equal,
        (None, Some(_)) => Ordering::Greater,
        (Some(_), None) => Ordering::Less,
        (Some(x), Some(y)) => {
            let (mut xs, mut ys) = (x.split('.'), y.split('.'));
            loop {
                match (xs.next(), ys.next()) {
                    (None, None) => return Ordering::Equal,
                    (None, Some(_)) => return Ordering::Less,
                    (Some(_), None) => return Ordering::Greater,
                    (Some(p), Some(q)) => {
                        let o = match (p.parse::<u64>(), q.parse::<u64>()) {
                            (Ok(m), Ok(n)) => m.cmp(&n),
                            (Ok(_), Err(_)) => Ordering::Less,
                            (Err(_), Ok(_)) => Ordering::Greater,
                            (Err(_), Err(_)) => p.cmp(q),
                        };
                        if o != Ordering::Equal {
                            return o;
                        }
                    }
                }
            }
        }
    }
}

/// The newest published version, or `None` when the running one is already it.
///
/// `include_prereleases` is the user's own switch (Settings → Updates). Off, this sees exactly
/// what the updater sees; on, a beta counts as something to offer -- and because a pre-release
/// is handed over as a file to run rather than installed in place, saying yes to one is still
/// a decision the user makes with their eyes open.
pub fn newest_of(
    releases: &[PastRelease],
    running: &str,
    include_prereleases: bool,
) -> Option<PastRelease> {
    releases
        .iter()
        .filter(|r| include_prereleases || !r.prerelease)
        .filter(|r| newer_than(&r.version, running))
        .max_by(|a, b| compare_versions(&a.version, &b.version))
        .cloned()
}

/// Every published version, newest first, with the file for this computer where there is one.
///
/// Unauthenticated: these are public releases, and remote control's rule holds here too -- no
/// token is needed, so none is sent.
pub async fn past_releases(running: &str) -> AppResult<Vec<PastRelease>> {
    let client = crate::github::client()?;
    let url = format!(
        "{}/repos/{RELEASES_REPO}/releases?per_page={}",
        crate::github::API,
        MAX_RELEASES + 5
    );
    let response = client
        .get(url)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
        .map_err(|e| {
            AppError::new(
                crate::error::ErrorKind::NetworkFailed,
                "Couldn't reach GitHub to list the earlier versions.",
            )
            .with_detail(e.to_string())
        })?;
    if !response.status().is_success() {
        return Err(AppError::internal(format!(
            "GitHub answered {} when asked for the list of versions.",
            response.status()
        )));
    }
    let body: Vec<serde_json::Value> = response.json().await.map_err(|e| {
        AppError::internal("GitHub's list of versions couldn't be read.").with_detail(e.to_string())
    })?;
    Ok(parse_releases(&body, &support().install_kind, running))
}

#[cfg(test)]
mod downgrade_tests {
    use super::*;
    use serde_json::json;

    fn sample() -> Vec<serde_json::Value> {
        vec![
            json!({
                "tag_name": "v0.8.0",
                "name": "GitPilot v0.8.0",
                "published_at": "2026-12-07T15:35:49Z",
                "prerelease": false,
                "draft": false,
                "html_url": "https://github.com/vinayakkam/gitpilot/releases/tag/v0.8.0",
                "assets": [
                    { "name": "GitPilot_0.8.0_x64-setup.exe", "browser_download_url": "https://x/setup.exe", "size": 4_000_000 },
                    { "name": "GitPilot_0.8.0_x64_en-US.msi", "browser_download_url": "https://x/app.msi", "size": 5_000_000 },
                    { "name": "GitPilot_0.8.0_x64_en-US.msi.sig", "browser_download_url": "https://x/app.msi.sig", "size": 90 },
                    { "name": "GitPilot_0.8.0_amd64.AppImage", "browser_download_url": "https://x/app.AppImage", "size": 80_000_000 },
                    { "name": "gitpilot-bin-0.8.0-1-x86_64.pkg.tar.zst", "browser_download_url": "https://x/app.pkg.tar.zst", "size": 6_000_000 }
                ]
            }),
            json!({
                "tag_name": "v0.7.3",
                "name": "GitPilot v0.7.3",
                "published_at": "2026-11-18T17:33:41Z",
                "prerelease": false,
                "draft": false,
                "html_url": "https://github.com/vinayakkam/gitpilot/releases/tag/v0.7.3",
                "assets": [
                    { "name": "GitPilot_0.7.3_amd64.deb", "browser_download_url": "https://x/old.deb", "size": 5_100_000 }
                ]
            }),
            json!({ "tag_name": "v0.9.0-draft", "draft": true, "assets": [] }),
        ]
    }

    #[test]
    fn each_install_gets_its_own_file() {
        let nsis = parse_releases(&sample(), "nsis", "0.8.0");
        assert_eq!(
            nsis[0].asset_name.as_deref(),
            Some("GitPilot_0.8.0_x64-setup.exe")
        );
        let msi = parse_releases(&sample(), "msi", "0.8.0");
        // The signature beside the installer must never be offered as the installer.
        assert_eq!(
            msi[0].asset_name.as_deref(),
            Some("GitPilot_0.8.0_x64_en-US.msi")
        );
        let arch = parse_releases(&sample(), "pacman", "0.8.0");
        assert_eq!(
            arch[0].asset_name.as_deref(),
            Some("gitpilot-bin-0.8.0-1-x86_64.pkg.tar.zst")
        );
    }

    #[test]
    fn a_release_without_a_file_for_this_computer_is_still_listed() {
        // 0.7.3 in the sample has only a .deb; a Windows user should still see that the version
        // exists and be able to open its page.
        let nsis = parse_releases(&sample(), "nsis", "0.8.0");
        assert_eq!(nsis[1].version, "0.7.3");
        assert_eq!(nsis[1].asset_url, None);
        assert!(nsis[1].page_url.ends_with("v0.7.3"));
    }

    #[test]
    fn the_running_version_is_marked_and_drafts_are_left_out() {
        let list = parse_releases(&sample(), "deb", "0.7.3");
        assert_eq!(list.len(), 2, "the draft should not be offered");
        assert!(!list[0].current);
        assert!(list[1].current);
        assert_eq!(
            list[1].asset_name.as_deref(),
            Some("GitPilot_0.7.3_amd64.deb")
        );
    }

    #[test]
    fn a_development_build_has_nothing_to_download() {
        let list = parse_releases(&sample(), "dev", "0.8.0");
        assert!(list.iter().all(|r| r.asset_url.is_none()));
        assert_eq!(asset_suffix("dev"), None);
    }
}

#[cfg(test)]
mod version_tests {
    use super::*;

    #[test]
    fn versions_compare_by_number_not_by_text() {
        assert!(newer_than("0.9.0", "0.8.12"));
        assert!(newer_than("0.8.12", "0.8.9")); // the one a string comparison gets wrong
        assert!(newer_than("1.0.0", "0.99.99"));
        assert!(!newer_than("0.8.2", "0.8.2"));
        assert!(!newer_than("0.8.1", "0.8.2"));
        assert!(newer_than("v0.8.3", "0.8.2"));
    }

    #[test]
    fn a_prerelease_leads_to_its_release_rather_than_following_it() {
        assert!(newer_than("0.9.0-beta.1", "0.8.2"));
        assert!(newer_than("0.9.0", "0.9.0-beta.1"));
        assert!(!newer_than("0.9.0-beta.1", "0.9.0"));
        assert!(!newer_than("0.9.0-beta.1", "0.9.0-beta.2"));
        // A later pre-release of the same version is newer: 0.8.6-1 is offered 0.8.6-2.
        assert!(newer_than("0.9.0-beta.2", "0.9.0-beta.1"));
        assert!(newer_than("0.8.6-2", "0.8.6-1"));
        assert!(newer_than("0.9.0-beta.10", "0.9.0-beta.2"));
        assert!(
            newer_than("0.9.0-beta", "0.9.0-1"),
            "a word sorts above a number"
        );
        assert!(newer_than("0.9.0-1.1", "0.9.0-1"));
        // Build metadata is not a pre-release.
        assert!(!newer_than("0.9.0", "0.9.0+abc"));
        assert!(!newer_than("0.9.0+abc", "0.9.0"));
    }

    fn rel(version: &str, prerelease: bool) -> PastRelease {
        PastRelease {
            version: version.into(),
            tag: format!("v{version}"),
            name: format!("GitPilot v{version}"),
            published_at: None,
            prerelease,
            asset_url: None,
            asset_name: None,
            asset_size: None,
            page_url: String::new(),
            current: false,
            newer: false,
        }
    }

    #[test]
    fn prereleases_are_offered_only_when_the_user_asked_for_them() {
        let all = vec![
            rel("0.9.0-beta.1", true),
            rel("0.8.2", false),
            rel("0.8.1", false),
        ];
        assert_eq!(newest_of(&all, "0.8.1", false).unwrap().version, "0.8.2");
        assert_eq!(
            newest_of(&all, "0.8.1", true).unwrap().version,
            "0.9.0-beta.1"
        );
        // Nothing newer than what is running means nothing to offer, either way.
        assert!(newest_of(&all, "0.9.0-beta.1", true).is_none());
        assert!(newest_of(&all, "0.8.2", false).is_none());
    }

    #[test]
    fn somebody_on_a_beta_is_still_offered_the_release_it_led_to() {
        let all = vec![rel("0.9.0", false), rel("0.9.0-beta.1", true)];
        assert_eq!(
            newest_of(&all, "0.9.0-beta.1", false).unwrap().version,
            "0.9.0"
        );
    }
}
