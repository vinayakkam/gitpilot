//! The other end: driving another computer's GitPilot from this one.
//!
//! Until 0.8.0 only the phone app could be a client. Nothing about the design needed that -- the
//! relay routes sealed blobs between two mailboxes and cares about neither end -- so this is the
//! phone's half of the conversation, in Rust: seal a command with the pairing key, post it to the
//! channel both ends derive, and wait for the answer.
//!
//! It is deliberately the *same* protocol, the same derived channel and the same small set of
//! commands. A computer gets nothing a phone doesn't: no extra command, no way round the
//! confirmation on the far machine, no force push. The only difference is the screen it is driven
//! from.
//!
//! Which also means the far computer cannot tell a computer from a phone, and shouldn't: what it
//! allows, it allows to one pairing, whatever is holding the other end of it.

use std::time::Duration;

use crate::error::{AppError, AppResult, ErrorKind};
use crate::remote::crypto::{self, Envelope, PairingKey, ReplayGuard};
use crate::remote::dispatch::{Command, Reply};
use crate::remote::relay::RelayClient;
use crate::remote::service::{now, pc_id};
use crate::secrets;
use crate::settings::RemoteComputer;
use crate::state::AppState;

/// How long to wait for the far computer to answer.
///
/// It polls every three seconds while it is being used and every fifteen when it is idle, so the
/// first command after a quiet spell is the slow one. Two of its idle intervals plus the work
/// itself fits comfortably here.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(45);
/// How often to look for the answer.
const LOOK_EVERY: Duration = Duration::from_millis(700);
/// After this long with nothing back, post the identical envelope again. The far computer keeps
/// the answer it already gave, so a resend can never do the work twice -- see `guard::Sentry`.
const RESEND_AFTER: Duration = Duration::from_secs(15);

/// Reads what the user pasted: either the whole phone-app link or the key on its own.
///
/// The link is what a QR code contains, so a user who has one in front of them can copy it rather
/// than squinting at the key inside it.
pub fn key_from_code(code: &str) -> AppResult<PairingKey> {
    let trimmed = code.trim();
    let raw = trimmed
        .rsplit_once("#k=")
        .map(|(_, k)| k)
        .unwrap_or(trimmed)
        .split('&')
        .next()
        .unwrap_or_default()
        .trim();
    PairingKey::from_b64(raw).map_err(|_| {
        AppError::invalid(
            "That isn't a pairing code. Copy it from Settings \u{2192} Remote control on the other computer.",
        )
    })
}

/// One computer this one can drive.
pub struct Controller {
    client: RelayClient,
    key: PairingKey,
    device: String,
}

impl Controller {
    pub fn new(relay_base: &str, key: PairingKey) -> AppResult<Self> {
        Ok(Self {
            client: RelayClient::new(relay_base)?,
            device: key.device_id(),
            key,
        })
    }

    pub fn device(&self) -> &str {
        &self.device
    }

    pub fn channel(&self) -> String {
        self.key.channel_id()
    }

    /// Puts the channel on the relay, as the far computer and the phone app both do.
    ///
    /// Needed because the relay keeps nothing on disk: whichever end speaks first after a restart
    /// recreates the channel from the key, and the secrets have to match for anyone else to be
    /// refused.
    async fn claim(&self) -> AppResult<()> {
        self.client
            .claim(
                &self.key.channel_id(),
                &self.key.pc_secret(),
                &self.key.phone_secret(),
            )
            .await?;
        Ok(())
    }

    /// Sends one command and waits for the far computer's answer.
    ///
    /// `seq` must rise with every command this end sends; it travels in the clear and is covered
    /// by the tag, so it cannot be rewritten in flight.
    pub async fn run(&self, cmd: &Command, seq: u64) -> AppResult<Reply> {
        let channel = self.key.channel_id();
        // This end writes into, and reads from, the mailbox the phone would: the far computer has
        // the other one, so neither can drain what it wrote itself.
        let secret = self.key.phone_secret();
        let json = serde_json::to_vec(cmd).map_err(|e| {
            AppError::new(ErrorKind::Internal, "Couldn't prepare that command.")
                .with_detail(e.to_string())
        })?;
        let sealed = crypto::seal(&self.key, &self.device, seq, now(), &json);
        let wire = serde_json::to_string(&sealed).map_err(|e| {
            AppError::new(ErrorKind::Internal, "Couldn't prepare that command.")
                .with_detail(e.to_string())
        })?;

        if !self.client.send(&channel, &secret, &wire).await? {
            // The relay has forgotten the channel. Put it back and send again.
            self.claim().await?;
            self.client.send(&channel, &secret, &wire).await?;
        }

        let deadline = tokio::time::Instant::now() + ANSWER_TIMEOUT;
        let mut resend_at = tokio::time::Instant::now() + RESEND_AFTER;
        let mut guard = ReplayGuard::new();
        while tokio::time::Instant::now() < deadline {
            tokio::time::sleep(LOOK_EVERY).await;
            if let Some(reply) = self.take_answer(&channel, &secret, &mut guard).await {
                return Ok(reply);
            }
            if tokio::time::Instant::now() >= resend_at {
                resend_at = tokio::time::Instant::now() + RESEND_AFTER;
                if !self
                    .client
                    .send(&channel, &secret, &wire)
                    .await
                    .unwrap_or(true)
                {
                    let _ = self.claim().await;
                    let _ = self.client.send(&channel, &secret, &wire).await;
                }
            }
        }

        Err(AppError::new(
            ErrorKind::Timeout,
            "That computer didn't answer. Is GitPilot running on it, with remote control turned on?",
        ))
    }

    /// Whatever is waiting for this end, opened. Anything that fails a check is ignored rather
    /// than shown: on a public channel, a bad message is indistinguishable from noise.
    async fn take_answer(
        &self,
        channel: &str,
        secret: &str,
        guard: &mut ReplayGuard,
    ) -> Option<Reply> {
        let polled = self.client.poll(channel, secret, 0).await.ok()??;
        for message in polled.messages {
            let Ok(env) = serde_json::from_str::<Envelope>(&message.body) else {
                continue;
            };
            let from = pc_id(&self.device);
            let Ok(plain) = crypto::open(&self.key, &env, &from, guard, now()) else {
                continue;
            };
            if let Ok(reply) = serde_json::from_slice::<Reply>(&plain) {
                return Some(reply);
            }
        }
        None
    }

    /// Is that computer listening, and how long ago did it last look for commands?
    pub async fn last_seen(&self) -> Option<f64> {
        self.client
            .poll(&self.key.channel_id(), &self.key.phone_secret(), 0)
            .await
            .ok()?
            .and_then(|p| p.peer_seen)
    }
}

// ---------------------------------------------------------------------------------------------
// Keeping the list: which computers this one can drive, and talking to them.
//
// The key lives in the OS keychain, exactly as a phone's does. Settings holds only what is
// useless on its own: the derived device id and channel, the name, and the sequence number.
// ---------------------------------------------------------------------------------------------

fn controller(state: &AppState, device: &str) -> AppResult<Controller> {
    let key = secrets::control_get(device)
        .and_then(|k| PairingKey::from_b64(&k).ok())
        .ok_or_else(|| {
            AppError::new(
                ErrorKind::Keychain,
                "That computer's key isn't in the system keychain any more. Remove it and add it again.",
            )
        })?;
    Controller::new(&state.settings().remote.relay_base, key)
}

/// Takes the next sequence number for a computer, and remembers it before the command is sent.
///
/// Before, not after: a number used twice would be a message the far computer could refuse, and
/// losing a few numbers to a command that never got sent costs nothing.
fn next_seq(state: &AppState, device: &str) -> u64 {
    let used = state
        .settings()
        .remote
        .computers
        .iter()
        .find(|c| c.device == device)
        .map(|c| c.seq_out)
        .unwrap_or(0);
    let next = used + 1;
    let id = device.to_string();
    let _ = state.update_settings(|s| {
        if let Some(c) = s.remote.computers.iter_mut().find(|c| c.device == id) {
            c.seq_out = next;
        }
    });
    next
}

/// Adds a computer from a pairing code, and checks it answers before keeping it.
///
/// The check matters: a code that was mistyped, or belongs to a machine that is switched off,
/// should fail here rather than leaving a row in Settings that never works. What comes back also
/// says what the far computer calls itself, which is a better name than anything we could invent.
pub async fn add(state: &AppState, code: &str, name: &str) -> AppResult<RemoteComputer> {
    let key = key_from_code(code)?;
    let device = key.device_id();

    if state
        .settings()
        .remote
        .devices
        .iter()
        .any(|d| d.id == device)
    {
        return Err(AppError::invalid(
            "That is this computer's own pairing code. Use the code shown on the computer you want to drive.",
        ));
    }
    if state.settings().remote.computers.len() >= 20 {
        return Err(AppError::invalid(
            "That's as many computers as GitPilot will hold.",
        ));
    }

    let controller = Controller::new(&state.settings().remote.relay_base, key.clone())?;
    controller.claim().await?;

    let typed = name.trim();
    let row = RemoteComputer {
        device: device.clone(),
        name: if typed.is_empty() {
            "That computer".to_string()
        } else {
            typed.to_string()
        },
        channel_id: key.channel_id(),
        added_at: now(),
        last_ok: None,
        seq_out: 0,
    };
    // The keychain first: a row whose key couldn't be stored is worse than no row.
    secrets::control_set(&device, &key.to_b64())?;
    let saved = row.clone();
    state.update_settings(|s| {
        s.remote.computers.retain(|c| c.device != device);
        s.remote.computers.push(saved);
    })?;

    // Now say hello. A failure here leaves the computer in the list -- it may simply be asleep --
    // and the pane shows the error.
    match run(state, &device, &Command::List).await {
        Ok(reply) => {
            let far_name = reply
                .data
                .as_ref()
                .and_then(|d| d.get("computer"))
                .and_then(|c| c.as_str())
                .map(str::to_string);
            let id = device.clone();
            let _ = state.update_settings(|s| {
                if let Some(c) = s.remote.computers.iter_mut().find(|c| c.device == id) {
                    if let Some(far) = far_name.filter(|n| !n.trim().is_empty()) {
                        if typed.is_empty() {
                            c.name = far;
                        }
                    }
                    c.last_ok = Some(now());
                }
            });
        }
        Err(e) => return Err(e),
    }

    state
        .settings()
        .remote
        .computers
        .into_iter()
        .find(|c| c.device == device)
        .ok_or_else(|| AppError::new(ErrorKind::Settings, "That computer couldn't be saved."))
}

/// Forgets a computer: its key and its row. The far machine still has its own entry for this
/// pairing, which it can remove there -- this end cannot unpair itself from the other side, by
/// design, because that would be a command that takes something away from someone else.
pub async fn remove(state: &AppState, device: &str) -> AppResult<()> {
    secrets::control_clear(device)?;
    state.update_settings(|s| {
        s.remote.computers.retain(|c| c.device != device);
    })
}

/// Runs one command on a computer in the list.
pub async fn run(state: &AppState, device: &str, cmd: &Command) -> AppResult<Reply> {
    let controller = controller(state, device)?;
    let reply = controller.run(cmd, next_seq(state, device)).await?;
    let id = device.to_string();
    let _ = state.update_settings(|s| {
        if let Some(c) = s.remote.computers.iter_mut().find(|c| c.device == id) {
            c.last_ok = Some(now());
        }
    });
    Ok(reply)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pasted_link_and_a_bare_key_both_work() {
        let key = PairingKey::generate();
        let bare = key.to_b64();
        let link = format!("https://olittechnologies.co.in/remote/#k={bare}");

        assert_eq!(key_from_code(&bare).unwrap().to_b64(), bare);
        assert_eq!(key_from_code(&link).unwrap().to_b64(), bare);
        assert_eq!(
            key_from_code(&format!("  {link}  ")).unwrap().to_b64(),
            bare
        );
    }

    #[test]
    fn rubbish_is_refused_with_somewhere_to_look() {
        for code in ["", "hello", "https://example.com/#k=short"] {
            let e = key_from_code(code).expect_err(&format!("{code:?} was accepted"));
            assert!(e.message.contains("Remote control"), "{}", e.message);
        }
    }

    #[test]
    fn both_ends_of_a_pairing_work_the_same_channel_out_of_the_same_key() {
        // What makes this possible at all: nothing is exchanged but the key.
        let key = PairingKey::generate();
        let controller = Controller::new("https://relay.example", key.clone()).unwrap();

        assert_eq!(controller.channel(), key.channel_id());
        assert_eq!(controller.device(), key.device_id());
        // And the answer is opened under the far computer's identity, never the sender's.
        assert_ne!(pc_id(controller.device()), controller.device());
    }
}
