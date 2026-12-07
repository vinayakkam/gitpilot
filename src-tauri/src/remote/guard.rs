//! What one paired device may do to this computer, and how often.
//!
//! `crypto` decides whether a message is genuine. This decides what happens next, and it holds the
//! two pieces of per-device state that only make sense together:
//!
//! * **A rate limit.** A genuine message is cheap to refuse and expensive to obey: every command
//!   runs git. A phone in a pocket with a stuck button, or a key that has been stolen, must not be
//!   able to keep this computer busy -- so a device gets a fixed budget per minute, and a smaller
//!   one for the commands that change something.
//! * **The last few answers.** The relay is a post box, and a post box loses things: if an answer
//!   is dropped the phone never learns whether its commit happened. Resending the *same* envelope
//!   is the obvious fix, but the replay guard would throw it away -- correctly, since it cannot
//!   tell a retry from an attack. Keeping the sealed answer settles it: the identical envelope is
//!   answered again from memory, and the work is never done twice.
//!
//! All of it is in memory and all of it is per device. Losing it on restart is safe: an empty
//! sentry refuses nothing and remembers nothing, and the clock window in `crypto` still bounds
//! anything old enough to predate it.

use std::collections::VecDeque;

use crate::remote::crypto::ReplayGuard;

/// How many commands one device may run in a minute.
pub const MAX_PER_MINUTE: usize = 60;
/// How many of those may change the repository. Enough to work with; nowhere near enough to grind
/// through a repository's history before the user can pull the plug in Settings.
pub const MAX_CHANGES_PER_MINUTE: usize = 20;
/// The window both limits are measured over.
pub const WINDOW_SECS: i64 = 60;

/// How many sealed answers to keep per device.
const ANSWERS_KEPT: usize = 8;
/// For how long. The phone gives up after 45 seconds, so this covers every retry it will make
/// while staying well inside the five minutes after which it would refuse the answer as stale.
const ANSWERS_FOR_SECS: i64 = 180;

/// A kept answer carries the timestamp it was sealed with, so it has to be dropped before the
/// phone would refuse it as stale. Checked here rather than hoped for.
const _: () = assert!(ANSWERS_FOR_SECS < crate::remote::crypto::MAX_CLOCK_SKEW_SECS);

/// Why a command was not run.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Limited {
    /// Too many commands of any kind.
    Commands,
    /// Too many commands that change something.
    Changes,
}

impl Limited {
    /// Said to the device, so it has to make sense on a phone screen.
    pub fn message(self) -> &'static str {
        match self {
            Self::Commands => {
                "Too many commands from this device in the last minute. Wait a moment."
            }
            Self::Changes => "Too many changes from this device in the last minute. Wait a moment.",
        }
    }
}

/// One device's running state: what it has already been heard saying, how much it has asked for
/// lately, and what it was last told.
#[derive(Debug, Default)]
pub struct Sentry {
    /// Nonces already accepted, so none is used twice. Owned here so a device has exactly one
    /// place where everything about it lives.
    pub replay: ReplayGuard,
    /// When each recent command arrived, and whether it changed anything.
    calls: VecDeque<(i64, bool)>,
    /// `(nonce, when, sealed answer)` for the last few commands.
    answers: VecDeque<(String, i64, String)>,
}

impl Sentry {
    pub fn new() -> Self {
        Self::default()
    }

    /// The answer this exact envelope already got, if it is still worth resending.
    ///
    /// Checked before anything else, so a retry costs nothing and never reaches git.
    pub fn answer_for(&self, nonce: &str, now: i64) -> Option<String> {
        self.answers
            .iter()
            .find(|(seen, when, _)| seen == nonce && (now - *when) <= ANSWERS_FOR_SECS)
            .map(|(_, _, sealed)| sealed.clone())
    }

    /// Keeps a sealed answer so the same envelope can be answered again.
    pub fn remember(&mut self, nonce: &str, now: i64, sealed: &str) {
        self.answers
            .push_back((nonce.to_string(), now, sealed.to_string()));
        while self.answers.len() > ANSWERS_KEPT {
            self.answers.pop_front();
        }
    }

    /// Records one command and says whether it is within the budget.
    ///
    /// `changes` marks the commands that write: they have their own, smaller allowance, and they
    /// also count towards the overall one.
    pub fn allow(&mut self, changes: bool, now: i64) -> Result<(), Limited> {
        self.calls
            .retain(|(when, _)| now.saturating_sub(*when) < WINDOW_SECS);
        if self.calls.len() >= MAX_PER_MINUTE {
            return Err(Limited::Commands);
        }
        if changes
            && self.calls.iter().filter(|(_, wrote)| *wrote).count() >= MAX_CHANGES_PER_MINUTE
        {
            return Err(Limited::Changes);
        }
        self.calls.push_back((now, changes));
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_device_can_work_normally() {
        let mut s = Sentry::new();
        for i in 0..MAX_CHANGES_PER_MINUTE {
            assert!(s.allow(true, 1000 + i as i64).is_ok(), "stopped at {i}");
        }
    }

    #[test]
    fn too_many_changes_are_refused_while_reading_still_works() {
        let mut s = Sentry::new();
        for _ in 0..MAX_CHANGES_PER_MINUTE {
            s.allow(true, 1000).unwrap();
        }

        assert_eq!(s.allow(true, 1000), Err(Limited::Changes));
        // Reading is still fine: the user should still be able to see what state they left it in.
        assert!(s.allow(false, 1000).is_ok());
    }

    #[test]
    fn too_many_commands_of_any_kind_are_refused() {
        let mut s = Sentry::new();
        for _ in 0..MAX_PER_MINUTE {
            s.allow(false, 1000).unwrap();
        }

        assert_eq!(s.allow(false, 1000), Err(Limited::Commands));
    }

    #[test]
    fn the_budget_comes_back_as_the_window_passes() {
        let mut s = Sentry::new();
        for _ in 0..MAX_PER_MINUTE {
            s.allow(false, 1000).unwrap();
        }

        assert!(s.allow(false, 1000 + WINDOW_SECS).is_ok());
    }

    #[test]
    fn the_same_envelope_is_answered_again_instead_of_being_redone() {
        let mut s = Sentry::new();
        s.remember("nonce-1", 1000, "sealed answer");

        assert_eq!(
            s.answer_for("nonce-1", 1030).as_deref(),
            Some("sealed answer")
        );
        assert!(s.answer_for("nonce-2", 1030).is_none());
    }

    #[test]
    fn a_kept_answer_is_dropped_before_the_phone_would_call_it_stale() {
        let mut s = Sentry::new();
        s.remember("nonce-1", 1000, "sealed answer");

        assert!(s.answer_for("nonce-1", 1000 + ANSWERS_FOR_SECS).is_some());
        assert!(s
            .answer_for("nonce-1", 1000 + ANSWERS_FOR_SECS + 1)
            .is_none());
    }

    #[test]
    fn only_the_last_few_answers_are_kept() {
        let mut s = Sentry::new();
        for i in 0..ANSWERS_KEPT + 3 {
            s.remember(&format!("nonce-{i}"), 1000, "sealed");
        }

        assert!(s.answer_for("nonce-0", 1000).is_none());
        assert!(s.answer_for("nonce-10", 1000).is_some());
    }
}
