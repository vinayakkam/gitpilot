//! Typed application settings stored as JSON in the app config directory.
//! Secrets (API keys) are NOT stored here — see `secrets.rs`.

use std::path::Path;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::{AppError, AppResult, ErrorKind};
use crate::git::repo::PullStrategy;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Theme {
    System,
    Light,
    Dark,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Density {
    Comfortable,
    Compact,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum DiffMode {
    Unified,
    Split,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum CommitConvention {
    None,
    Conventional,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum AiProviderKind {
    /// OpenRouter: one key for models from many labs. The default.
    OpenRouter,
    /// The Claude Code CLI, signed in with the user's Claude account (no API key).
    ClaudeCode,
    Anthropic,
    OpenAiCompatible,
}

impl AiProviderKind {
    /// Model used when the user switches to this provider.
    pub fn default_model(self) -> &'static str {
        match self {
            AiProviderKind::OpenRouter => DEFAULT_OPENROUTER_MODEL,
            AiProviderKind::ClaudeCode => "haiku",
            AiProviderKind::Anthropic => "claude-haiku-5-5",
            AiProviderKind::OpenAiCompatible => "",
        }
    }
}

/// OpenRouter's auto router picks a suitable model for each request.
pub const DEFAULT_OPENROUTER_MODEL: &str = "openrouter/auto";

/// Accent colours offered in Settings → Appearance. Custom colours are stored as `#rrggbb`.
pub const ACCENT_PRESETS: &[&str] = &[
    "blue", "indigo", "violet", "pink", "red", "orange", "amber", "green", "teal", "cyan", "slate",
];

pub const SETTINGS_VERSION: u32 = 3;

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct AiSettings {
    /// External AI processing is opt-in.
    pub enabled: bool,
    pub provider: AiProviderKind,
    pub model: String,
    /// Base URL for OpenAI-compatible providers, e.g. https://api.openai.com/v1 or http://localhost:11434/v1
    pub base_url: String,
    /// Ask for a body paragraph in addition to the subject line.
    pub include_body: bool,
    /// The user has read the privacy notice about sending staged diffs.
    pub privacy_acknowledged: bool,
}

impl Default for AiSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            provider: AiProviderKind::OpenRouter,
            model: DEFAULT_OPENROUTER_MODEL.into(),
            base_url: String::new(),
            include_body: true,
            privacy_acknowledged: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct ClaudeCodeSettings {
    /// Explicit path to the `claude` executable; empty = auto-detect.
    pub path: String,
    /// Linux only: terminal emulator executable to launch Claude Code in; empty = auto.
    pub terminal: String,
    /// Include the selected prompt as Claude Code's initial message when launching.
    pub send_prompt_on_launch: bool,
}

impl Default for ClaudeCodeSettings {
    fn default() -> Self {
        Self {
            path: String::new(),
            terminal: String::new(),
            send_prompt_on_launch: true,
        }
    }
}

/// The coding assistant the Assistant view opens in a terminal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum AssistantTool {
    #[default]
    ClaudeCode,
    OpenCode,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct OpenCodeSettings {
    /// Explicit path to the `opencode` executable; empty = auto-detect.
    pub path: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct ToolsSettings {
    /// Editor id from `editors::detect` ("vscode", "zed", …, "custom"); empty = first one found.
    pub editor: String,
    /// The editor executable used when `editor` is "custom".
    pub editor_path: String,
    /// `git mergetool --tool` name (meld, kdiff3, vscode, …); empty = Git's merge.tool setting.
    pub merge_tool: String,
}

/// What the sidebar shows, and in what order.
///
/// The ids are the sections' own (`overview`, `changes`, …), kept as strings because the list
/// of sections belongs to the frontend: a section GitPilot no longer has is simply ignored, and
/// one it has gained appears in its default place without anybody having to migrate a file.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct SidebarSettings {
    /// Sections in the order the user put them. Any not listed keep their default place.
    pub order: Vec<String>,
    /// Sections the user hid. The one in front is always shown anyway, so nobody gets stuck.
    pub hidden: Vec<String>,
    /// The "Workspace" / "Collaborate" / "Help" headings.
    pub show_groups: bool,
    /// The number of changed files beside Changes.
    pub show_counts: bool,
}

impl Default for SidebarSettings {
    fn default() -> Self {
        Self {
            order: Vec::new(),
            hidden: Vec::new(),
            show_groups: true,
            show_counts: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct GitHubSettings {
    /// Client ID of a GitHub OAuth app with device flow enabled, used for "Sign in with GitHub".
    /// Empty = the ID built into this version of GitPilot, if any.
    pub client_id: String,
    /// Use the GitHub sign-in (when signed in) for clone/fetch/pull/push to https://github.com.
    pub use_for_https: bool,
}

impl Default for GitHubSettings {
    fn default() -> Self {
        Self {
            client_id: String::new(),
            use_for_https: true,
        }
    }
}

/// One phone that has been paired with this computer.
///
/// The keys are not here: the pairing key and the relay secret live in the OS keychain, because
/// `settings.json` is an ordinary readable file that people copy between machines.
#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct RemoteDevice {
    /// Our name for this phone; also the device id inside every sealed envelope.
    pub id: String,
    /// What the user calls it, e.g. "Pixel".
    pub name: String,
    /// The relay channel this phone talks through.
    pub channel_id: String,
    #[ts(type = "number")]
    pub paired_at: i64,
    /// Last time anything was heard from it.
    #[ts(type = "number | null")]
    pub last_seen: Option<i64>,
    /// Highest sequence number accepted from this phone; replays are anything at or below it.
    /// Kept here so it survives a restart -- in memory only, a restart would reopen that window.
    #[ts(type = "number")]
    pub seq_in: u64,
    /// Next sequence number this computer will use when answering it.
    #[ts(type = "number")]
    pub seq_out: u64,
    /// What this device may do without being confirmed on the computer again.
    pub allow: RemoteAllow,
}

/// What a paired device has been allowed to do, one switch per kind of command.
///
/// Remote control exists for when you are not at the desk, so every kind of command is a switch
/// you can turn on or off for that device alone, in Settings -> Remote control. A phone you trust
/// can be allowed to push without ever asking again; a phone you lent someone can be cut back to
/// looking at the repository list and nothing else.
///
/// The four that cannot lose work -- reading, looking at a diff, staging and fetching -- start on,
/// because a device that can do none of them is not paired in any useful sense, and because an
/// older settings file has to keep working: those fields are missing there and default to on. The
/// three that change history, the working tree or a remote start off, and the first time one is
/// used the computer shows who is asking and for what. "Always allow" ticks it here.
///
/// Turning one of the safe four off is a deliberate act, so it is refused on the spot rather than
/// put to the person at the computer: they already answered.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct RemoteAllow {
    /// See the repositories, their branch and what has changed.
    pub read: bool,
    /// Look at one file's changes.
    pub diff: bool,
    /// Stage and unstage files.
    pub stage: bool,
    /// Fetch from a remote, which changes nothing in the working tree.
    pub fetch: bool,
    /// Commit what has been staged.
    pub commit: bool,
    /// Pull, which changes the working tree.
    pub pull: bool,
    /// Push to a remote, where other people can see it. Never a force push, allowed or not.
    pub push: bool,
}

impl Default for RemoteAllow {
    fn default() -> Self {
        Self {
            read: true,
            diff: true,
            stage: true,
            fetch: true,
            commit: false,
            pull: false,
            push: false,
        }
    }
}

/// One computer *this* one can drive (0.8.0). The opposite end of the same kind of pairing.
///
/// Its key is in the OS keychain, like a phone's, under its own name -- never here.
#[derive(Debug, Clone, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct RemoteComputer {
    /// The device id this end puts in every envelope, derived from the key.
    pub device: String,
    /// What the far computer calls itself, once it has said; otherwise what the user typed.
    pub name: String,
    pub channel_id: String,
    #[ts(type = "number")]
    pub added_at: i64,
    /// Last time it answered.
    #[ts(type = "number | null")]
    pub last_ok: Option<i64>,
    /// Next sequence number this end will use. Rises with every command sent.
    #[ts(type = "number")]
    pub seq_out: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct RemoteSettings {
    /// Off until the user turns it on and pairs a phone. Nothing is contacted while this is false.
    pub enabled: bool,
    /// The relay to use. Changing it only changes where sealed blobs are posted; it never gets a
    /// key, so a different relay cannot read or forge anything.
    pub relay_base: String,
    pub devices: Vec<RemoteDevice>,
    /// Computers this one can drive. Independent of `enabled`, which is only about being driven:
    /// controlling another machine does not mean letting anything control this one.
    pub computers: Vec<RemoteComputer>,
}

impl Default for RemoteSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            relay_base: crate::remote::relay::DEFAULT_BASE.to_string(),
            devices: Vec::new(),
            computers: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase", default)]
#[ts(export)]
pub struct Settings {
    /// Bumped when defaults change in a way existing settings files should pick up (see `migrate`).
    pub settings_version: u32,
    pub theme: Theme,
    /// Accent colour: a preset name from `ACCENT_PRESETS` or a custom `#rrggbb`.
    pub accent: String,
    pub density: Density,
    /// What the sidebar shows, and in what order.
    #[serde(default)]
    pub sidebar: SidebarSettings,
    pub diff_mode: DiffMode,
    pub syntax_highlighting: bool,
    /// Explicit git executable; empty = auto-detect.
    pub git_path: String,
    /// Initial branch name used when GitPilot initializes a repository; empty = Git's default.
    pub default_branch: String,
    pub pull_strategy: PullStrategy,
    pub commit_convention: CommitConvention,
    /// Warn before committing files with Windows (CRLF) line endings into an LF repository.
    pub check_line_endings: bool,
    pub ai: AiSettings,
    /// Claude Code's path, plus the terminal and launch options shared by every assistant.
    pub claude_code: ClaudeCodeSettings,
    pub assistant_tool: AssistantTool,
    pub opencode: OpenCodeSettings,
    pub github: GitHubSettings,
    /// Remote control from a paired phone (0.7.0). Off by default.
    pub remote: RemoteSettings,
    /// Code editor and merge tool.
    pub tools: ToolsSettings,
    /// Reopen the last repository on startup.
    pub reopen_last_repo: bool,
    /// Refresh the file list as soon as files change on disk.
    pub auto_refresh: bool,
    /// Fetch the open repository in the background every this many seconds (0 = off).
    pub auto_fetch_seconds: u32,
    /// 0.5.0 stored the interval in minutes; read once by `migrate`, never written.
    #[serde(skip_serializing)]
    #[ts(skip)]
    pub auto_fetch_minutes: Option<u32>,
    /// Show a notification when operations succeed (errors are always shown).
    pub success_notifications: bool,
    /// Also show background fetch news as desktop notifications while GitPilot isn't in front.
    pub desktop_notifications: bool,
    /// Fun mode: pull a rope, push a car uphill, throw a ball or stamp before those actions.
    pub fun_mode: bool,
    /// Token burner mode: watch an agent write the last commit out, line by line, while
    /// nothing whatsoever happens. Kashish thought this is fun.
    #[serde(default)]
    pub token_burner: bool,
    /// Short explanations shown the first time something happens (staging, conflicts, …).
    pub tips: bool,
    /// Tips the user closed (ids like "stage", "conflict").
    pub dismissed_tips: Vec<String>,
    /// Look for a new version on startup (at most once a day).
    pub check_for_updates: bool,
    /// Count pre-releases as versions worth offering. Off by default: a pre-release is for
    /// somebody who has said they want to be early, not for everybody who leaves updates on.
    #[serde(default)]
    pub prerelease_updates: bool,
    /// A version the user said no to. GitPilot stops offering that one, and only that one: the
    /// next release asks again, so saying "not this one" never means "never again".
    #[serde(default)]
    pub skipped_update: String,
    #[ts(type = "number | null")]
    pub last_repo_id: Option<i64>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            // Missing in files written before versioning; `migrate` brings them up to date.
            settings_version: 0,
            theme: Theme::System,
            accent: "blue".into(),
            density: Density::Comfortable,
            sidebar: SidebarSettings::default(),
            diff_mode: DiffMode::Unified,
            syntax_highlighting: true,
            git_path: String::new(),
            default_branch: String::new(),
            pull_strategy: PullStrategy::FfOnly,
            commit_convention: CommitConvention::None,
            check_line_endings: true,
            ai: AiSettings::default(),
            remote: RemoteSettings::default(),
            claude_code: ClaudeCodeSettings::default(),
            assistant_tool: AssistantTool::default(),
            opencode: OpenCodeSettings::default(),
            github: GitHubSettings::default(),
            tools: ToolsSettings::default(),
            reopen_last_repo: true,
            auto_refresh: true,
            auto_fetch_seconds: 60,
            auto_fetch_minutes: None,
            success_notifications: true,
            desktop_notifications: false,
            fun_mode: false,
            token_burner: false,
            tips: true,
            dismissed_tips: Vec::new(),
            check_for_updates: true,
            prerelease_updates: false,
            skipped_update: String::new(),
            last_repo_id: None,
        }
    }
}

pub fn is_valid_accent(a: &str) -> bool {
    ACCENT_PRESETS.contains(&a)
        || (a.len() == 7 && a.starts_with('#') && a[1..].chars().all(|c| c.is_ascii_hexdigit()))
}

impl Settings {
    /// Takes the parts only the backend writes from `current`, for a save that comes from a window.
    ///
    /// A window holds a copy of the settings and sends all of it back when one switch changes.
    /// Remote control's state moves on its own meanwhile: a phone pairs or unpairs itself, "Always
    /// allow" is ticked from the computer's question, sequence numbers and last-seen times change
    /// with every message. Taken from the window, an old copy would undo those: bring back a phone
    /// that forgot this computer, or take a permission away again. Every change to them goes
    /// through remote control's own commands instead, never through a settings save.
    pub fn keep_backend_owned(&mut self, current: &Settings) {
        self.last_repo_id = current.last_repo_id;
        self.remote = current.remote.clone();
    }

    /// Upgrades settings written by older versions.
    pub fn migrate(&mut self) {
        if self.settings_version < 2 {
            // 0.3.0 made OpenRouter the default AI provider. Switch people who never set AI up
            // (still on the old Anthropic default, never enabled); keep anyone who configured it.
            let ai = &self.ai;
            if !ai.enabled
                && !ai.privacy_acknowledged
                && ai.provider == AiProviderKind::Anthropic
                && ai.model == "claude-haiku-5-5"
                && ai.base_url.is_empty()
            {
                self.ai.provider = AiProviderKind::OpenRouter;
                self.ai.model = DEFAULT_OPENROUTER_MODEL.into();
            }
        }
        if self.settings_version < 3 {
            // 0.5.1 counts the background fetch interval in seconds and fetches every minute
            // by default. Someone who turned it off in 0.5.0 keeps it off.
            if self.auto_fetch_minutes == Some(0) {
                self.auto_fetch_seconds = 0;
            }
        }
        self.auto_fetch_minutes = None;
        if !is_valid_accent(&self.accent) {
            self.accent = "blue".into();
        }
        self.settings_version = SETTINGS_VERSION;
    }

    pub fn validate(&self) -> AppResult<()> {
        let relay = self.remote.relay_base.trim();
        if relay.is_empty()
            || !(relay.starts_with("https://") || relay.starts_with("http://127.0.0.1"))
        {
            return Err(AppError::invalid(
                "The remote-control relay address has to start with https:// .",
            ));
        }
        if self.remote.devices.len() > 20 {
            return Err(AppError::invalid(
                "That's more paired phones than GitPilot keeps.",
            ));
        }
        if self
            .remote
            .devices
            .iter()
            .any(|d| d.id.trim().is_empty() || d.channel_id.trim().is_empty() || d.name.len() > 60)
        {
            return Err(AppError::invalid("A paired phone's details aren't valid."));
        }
        if !is_valid_accent(&self.accent) {
            return Err(AppError::invalid(
                "Choose one of the accent colours or enter a colour like #3550c8.",
            ));
        }
        if !AUTO_FETCH_SECONDS.contains(&self.auto_fetch_seconds) {
            return Err(AppError::invalid(
                "Choose how often to fetch: off, every 15 or 30 seconds, or every 1, 5, 15 or 30 minutes.",
            ));
        }
        if self.sidebar.order.len() > 40
            || self.sidebar.hidden.len() > 40
            || self
                .sidebar
                .order
                .iter()
                .chain(self.sidebar.hidden.iter())
                .any(|id| id.is_empty() || id.len() > 40)
        {
            return Err(AppError::invalid("Those sidebar settings aren't valid."));
        }
        if self.dismissed_tips.len() > 100
            || self
                .dismissed_tips
                .iter()
                .any(|t| !is_valid_tool_name(t) || t.is_empty())
        {
            return Err(AppError::invalid("The list of dismissed tips isn't valid."));
        }
        if !is_valid_tool_name(&self.tools.merge_tool) {
            return Err(AppError::invalid(
                "A merge tool name has only letters, digits, - and _ (for example meld or kdiff3).",
            ));
        }
        let b = self.default_branch.trim();
        if !b.is_empty() {
            crate::git::validate::ref_name(b)?;
        }
        if self.ai.provider == AiProviderKind::OpenAiCompatible && self.ai.enabled {
            let u = self.ai.base_url.trim();
            if !(u.starts_with("https://") || u.starts_with("http://")) {
                return Err(AppError::invalid("Enter the provider's base URL, starting with https:// (or http:// for a local server)."));
            }
        }
        let id = self.github.client_id.trim();
        if !id.is_empty() && !crate::github::is_valid_client_id(id) {
            return Err(AppError::invalid(
                "That doesn't look like a GitHub client ID. Copy it from your OAuth app's settings page.",
            ));
        }
        if self.ai.model.trim().is_empty()
            && self.ai.enabled
            && self.ai.provider != AiProviderKind::ClaudeCode
        {
            return Err(AppError::invalid("Enter a model name."));
        }
        Ok(())
    }
}

/// `git mergetool --tool` names: empty (use Git's setting) or a plain identifier.
pub fn is_valid_tool_name(t: &str) -> bool {
    t.len() <= 40
        && t.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// The choices offered for `auto_fetch_seconds`.
pub const AUTO_FETCH_SECONDS: [u32; 7] = [0, 15, 30, 60, 300, 900, 1800];

pub fn load(path: &Path) -> Settings {
    let mut s = load_raw(path);
    s.migrate();
    s
}

fn load_raw(path: &Path) -> Settings {
    match std::fs::read_to_string(path) {
        Ok(s) => serde_json::from_str(&s).unwrap_or_else(|_| {
            // Keep the unreadable file for inspection instead of silently losing it.
            let _ = std::fs::rename(path, path.with_extension("json.invalid"));
            Settings::default()
        }),
        Err(_) => Settings::default(),
    }
}

pub fn save(path: &Path, s: &Settings) -> AppResult<()> {
    let json = serde_json::to_string_pretty(s).map_err(|e| {
        AppError::new(ErrorKind::Settings, "Settings couldn't be saved.").with_detail(e.to_string())
    })?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    // Write-then-rename so a crash never leaves a half-written file.
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json)?;
    std::fs::rename(&tmp, path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_save_from_a_window_never_undoes_what_remote_control_changed() {
        let mut current = Settings::default();
        current.remote.enabled = true;
        current.remote.devices.push(RemoteDevice {
            id: "phone".into(),
            seq_in: 41,
            ..RemoteDevice::default()
        });
        current.last_repo_id = Some(3);
        // The window's copy is from before the phone paired, and changes the theme.
        let mut from_window = Settings {
            theme: Theme::Dark,
            ..Settings::default()
        };
        from_window.keep_backend_owned(&current);
        assert_eq!(from_window.theme, Theme::Dark);
        assert!(from_window.remote.enabled);
        assert_eq!(from_window.remote.devices[0].seq_in, 41);
        assert_eq!(from_window.last_repo_id, Some(3));
    }

    #[test]
    fn roundtrip_and_tolerates_missing_fields() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("settings.json");
        let s = Settings {
            theme: Theme::Dark,
            ai: AiSettings {
                model: "x".into(),
                ..AiSettings::default()
            },
            ..Settings::default()
        };
        save(&p, &s).unwrap();
        let back = load(&p);
        assert_eq!(back.theme, Theme::Dark);
        assert_eq!(back.ai.model, "x");

        std::fs::write(&p, r#"{"theme":"light","unknownField":1}"#).unwrap();
        let partial = load(&p);
        assert_eq!(partial.theme, Theme::Light);
        assert_eq!(partial.pull_strategy, PullStrategy::FfOnly);
    }

    #[test]
    fn migrates_untouched_ai_settings_to_openrouter() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("settings.json");
        // A 0.2.x file with AI never set up.
        std::fs::write(
            &p,
            r#"{"theme":"dark","ai":{"enabled":false,"provider":"anthropic","model":"claude-haiku-5-5","baseUrl":"","includeBody":true,"privacyAcknowledged":false}}"#,
        )
        .unwrap();
        let s = load(&p);
        assert_eq!(s.ai.provider, AiProviderKind::OpenRouter);
        assert_eq!(s.ai.model, DEFAULT_OPENROUTER_MODEL);
        assert_eq!(s.accent, "blue");
        assert!(s.check_line_endings);
        assert_eq!(s.settings_version, SETTINGS_VERSION);

        // Someone who configured Anthropic keeps it.
        std::fs::write(
            &p,
            r#"{"ai":{"enabled":true,"provider":"anthropic","model":"claude-haiku-5-5","privacyAcknowledged":true}}"#,
        )
        .unwrap();
        assert_eq!(load(&p).ai.provider, AiProviderKind::Anthropic);

        // A migrated file is not migrated again.
        let mut s = Settings::default();
        s.migrate();
        s.ai.provider = AiProviderKind::Anthropic;
        s.ai.model = "claude-haiku-5-5".into();
        save(&p, &s).unwrap();
        assert_eq!(load(&p).ai.provider, AiProviderKind::Anthropic);
    }

    #[test]
    fn github_https_defaults_on_for_old_settings_files() {
        let s: Settings = serde_json::from_str(r#"{"github":{"clientId":"Ov23abc"}}"#).unwrap();
        assert!(s.github.use_for_https);
        assert_eq!(s.github.client_id, "Ov23abc");
        let s: Settings = serde_json::from_str(r#"{"github":{"useForHttps":false}}"#).unwrap();
        assert!(!s.github.use_for_https);
    }

    #[test]
    fn auto_fetch_interval_is_one_of_the_choices() {
        let mut s = Settings::default();
        assert_eq!(s.auto_fetch_seconds, 60);
        assert!(s.validate().is_ok());
        s.auto_fetch_seconds = 7;
        assert!(s.validate().is_err());
        for ok in [0, 15, 30, 1800] {
            s.auto_fetch_seconds = ok;
            assert!(s.validate().is_ok());
        }
    }

    #[test]
    fn migrates_the_minutes_interval_from_0_5_0() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("settings.json");
        std::fs::write(&p, r#"{"settingsVersion":2,"autoFetchMinutes":0}"#).unwrap();
        assert_eq!(load(&p).auto_fetch_seconds, 0, "off stays off");
        std::fs::write(&p, r#"{"settingsVersion":2,"autoFetchMinutes":15}"#).unwrap();
        let s = load(&p);
        assert_eq!(
            s.auto_fetch_seconds, 60,
            "moves to the new 1-minute default"
        );
        assert_eq!(s.settings_version, SETTINGS_VERSION);
        let json = serde_json::to_string(&s).unwrap();
        assert!(
            !json.contains("autoFetchMinutes"),
            "the old field isn't written back"
        );
        // A 0.5.1 file isn't migrated again.
        std::fs::write(
            &p,
            r#"{"settingsVersion":3,"autoFetchSeconds":900,"autoFetchMinutes":0}"#,
        )
        .unwrap();
        assert_eq!(load(&p).auto_fetch_seconds, 900);
    }

    #[test]
    fn merge_tool_names() {
        assert!(is_valid_tool_name(""));
        assert!(is_valid_tool_name("kdiff3"));
        assert!(is_valid_tool_name("tortoise_merge-2"));
        assert!(!is_valid_tool_name("meld; rm"));
        assert!(!is_valid_tool_name("--extcmd=x"));
    }

    #[test]
    fn accent_validation() {
        assert!(is_valid_accent("blue"));
        assert!(is_valid_accent("#12abEF"));
        assert!(!is_valid_accent("#12ab"));
        assert!(!is_valid_accent("url(x)"));
        let s = Settings {
            accent: "nope".into(),
            ..Settings::default()
        };
        assert!(s.validate().is_err());
    }

    #[test]
    fn corrupt_file_is_preserved() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("settings.json");
        std::fs::write(&p, "{not json").unwrap();
        let s = load(&p);
        assert_eq!(s.theme, Theme::System);
        assert!(p.with_extension("json.invalid").exists());
    }
}
