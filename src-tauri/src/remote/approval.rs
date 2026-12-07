//! Asking the person at the computer before a device changes anything.
//!
//! Remote control is the one feature that acts while nobody is looking at GitPilot, so the things
//! that cannot be taken back do not simply happen. The first time a paired device wants to commit,
//! pull or push, this puts the question on the computer's own screen -- which device, what it wants
//! to do, and to which repository -- and waits for an answer. "Always allow" ticks that one kind of
//! command for that one device in Settings, so the question is asked once rather than every time.
//!
//! Three rules shape it:
//!
//! * **Reading never asks.** Listing repositories, opening one and looking at a file's changes are
//!   what pairing was for; a confirmation on each of those would make the feature useless.
//! * **Nobody at the computer means no.** The wait is short and ends in a refusal the device can
//!   read, never in a command that runs an hour later when the user happens to walk past.
//! * **The answer is per device.** Allowing a phone to push says nothing about any other device,
//!   and removing the phone takes its permissions with it.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::settings::{RemoteAllow, RemoteDevice};
use crate::state::AppState;

/// How long a device waits for someone to answer. The phone gives up at 45 seconds, so this
/// leaves it time to show the refusal rather than its own "no answer" message.
pub const WAIT: Duration = Duration::from_secs(30);

/// What a command needs permission for. Reading needs nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Need {
    /// Listing, opening, diffing, staging, fetching: nothing that cannot be undone with a click.
    Nothing,
    Commit,
    Pull,
    Push,
}

impl Need {
    /// Is this one already allowed for that device?
    pub fn allowed_by(self, allow: &RemoteAllow) -> bool {
        match self {
            Self::Nothing => true,
            Self::Commit => allow.commit,
            Self::Pull => allow.pull,
            Self::Push => allow.push,
        }
    }

    /// Ticks this one, for "Always allow".
    pub fn grant(self, allow: &mut RemoteAllow) {
        match self {
            Self::Nothing => {}
            Self::Commit => allow.commit = true,
            Self::Pull => allow.pull = true,
            Self::Push => allow.push = true,
        }
    }

    /// What the dialog on the computer says is being asked for.
    pub fn asking(self) -> &'static str {
        match self {
            Self::Nothing => "read this repository",
            Self::Commit => "commit the staged changes",
            Self::Pull => "pull from the remote",
            Self::Push => "push to the remote",
        }
    }

    /// What the device is told when it isn't allowed.
    pub fn refusal(self) -> String {
        format!(
            "Not allowed yet: say yes on the computer, or turn this on in Settings \u{2192} Remote control. ({})",
            self.asking()
        )
    }
}

/// One command waiting for an answer, as the dialog on the computer shows it.
#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PendingApproval {
    /// Random, and only valid while the device is waiting: answering it twice does nothing.
    pub id: String,
    pub device: String,
    /// What the user called the device.
    pub device_name: String,
    pub need: Need,
    /// The sentence the dialog leads with, e.g. "Pixel wants to push to the remote".
    pub asking: String,
    /// Which repository, by name, when the command is about one.
    pub repo: Option<String>,
    #[ts(type = "number")]
    pub asked_at: i64,
}

/// What the user said.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum Decision {
    /// Allow this one command, and ask again next time.
    Once,
    /// Allow this kind of command from this device from now on.
    Always,
    Refuse,
}

/// The answer to "may this command run?".
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verdict {
    Allowed,
    /// With the sentence to send back.
    Refused(String),
}

fn request_id() -> String {
    use rand::RngCore;
    let mut bytes = [0u8; 9];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    base64::Engine::encode(&base64::engine::general_purpose::URL_SAFE_NO_PAD, bytes)
}

/// Decides whether one command may run, asking on this computer if it has to.
pub async fn check(
    state: &AppState,
    device: &RemoteDevice,
    need: Need,
    repo: Option<String>,
) -> Verdict {
    check_within(state, device, need, repo, WAIT).await
}

/// The same, with the wait spelled out. Only the tests pass anything but `WAIT`: waiting half a
/// minute for an answer nobody is going to give is the right behaviour and a poor test.
pub async fn check_within(
    state: &AppState,
    device: &RemoteDevice,
    need: Need,
    repo: Option<String>,
    wait: Duration,
) -> Verdict {
    if need.allowed_by(&device.allow) {
        return Verdict::Allowed;
    }

    let pending = PendingApproval {
        id: request_id(),
        device: device.id.clone(),
        device_name: device.name.clone(),
        need,
        asking: format!("{} wants to {}", device.name, need.asking()),
        repo,
        asked_at: crate::remote::service::now(),
    };
    let id = pending.id.clone();
    let waiting = state.approval_ask(pending.clone());
    // The dialog is driven by this event; `remote_pending_approvals` covers a window that was
    // opened after it was sent.
    state.emit("remote-approval", pending);

    let decided = match tokio::time::timeout(wait, waiting).await {
        Ok(Ok(decision)) => decision,
        // Nobody answered, or the window went away: a refusal, never a silent allow.
        _ => {
            state.approval_withdraw(&id);
            state.emit("remote-approval-done", id);
            return Verdict::Refused(format!(
                "Nobody confirmed this on the computer. {}",
                need.refusal()
            ));
        }
    };
    state.emit("remote-approval-done", id);

    match decided {
        Decision::Once => Verdict::Allowed,
        Decision::Always => {
            let device_id = device.id.clone();
            let _ = state.update_settings(|s| {
                if let Some(d) = s.remote.devices.iter_mut().find(|d| d.id == device_id) {
                    need.grant(&mut d.allow);
                }
            });
            Verdict::Allowed
        }
        Decision::Refuse => Verdict::Refused(format!("Refused on the computer. {}", need.asking())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reading_never_needs_permission() {
        assert!(Need::Nothing.allowed_by(&RemoteAllow::default()));
    }

    #[test]
    fn writing_starts_out_needing_permission() {
        let fresh = RemoteAllow::default();
        for need in [Need::Commit, Need::Pull, Need::Push] {
            assert!(!need.allowed_by(&fresh), "{need:?} was allowed by default");
        }
    }

    #[test]
    fn allowing_one_kind_allows_only_that_kind() {
        let mut allow = RemoteAllow::default();
        Need::Push.grant(&mut allow);

        assert!(Need::Push.allowed_by(&allow));
        assert!(!Need::Commit.allowed_by(&allow));
        assert!(!Need::Pull.allowed_by(&allow));
    }

    #[test]
    fn a_refusal_says_where_to_change_it() {
        let text = Need::Push.refusal();
        assert!(text.contains("Remote control"), "{text}");
        assert!(text.contains("push"), "{text}");
    }

    #[test]
    fn a_request_id_is_not_guessable() {
        let (a, b) = (request_id(), request_id());
        assert_ne!(a, b);
        assert!(a.len() >= 12, "{a}");
    }
}
