//! What a paired phone can and cannot do, against real temporary repositories.
//!
//! The unit tests cover the envelope and the relay client; this covers the part that matters to
//! the user: a command from the phone does the same thing a click in the app does, and everything
//! outside the short list is refused.

use std::path::{Path, PathBuf};
use std::sync::Once;

use gitpilot_lib::error::ErrorKind;
use gitpilot_lib::git::locate::locate_git;
use gitpilot_lib::git::repo::{self, Repo};
use gitpilot_lib::git::status::Area;
use gitpilot_lib::git::Git;
use gitpilot_lib::remote::approval::{self, Decision, Need, PendingApproval};
use gitpilot_lib::remote::crypto::{self, PairingKey, ReplayGuard};
use gitpilot_lib::remote::dispatch::{dispatch, Command, Reply};
use gitpilot_lib::remote::service;
use gitpilot_lib::settings::RemoteDevice;
use gitpilot_lib::state::AppState;
use tempfile::TempDir;

static ENV: Once = Once::new();

fn setup_env() {
    ENV.call_once(|| {
        let dir = std::env::temp_dir().join(format!("gitpilot-remote-home-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let cfg = dir.join("gitconfig");
        std::fs::write(
            &cfg,
            "[user]\n\tname = Test User\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n",
        )
        .unwrap();
        std::env::set_var("GIT_CONFIG_GLOBAL", &cfg);
        std::env::set_var("GIT_CONFIG_NOSYSTEM", "1");
    });
}

fn git() -> Git {
    setup_env();
    Git::new(locate_git(None).expect("git must be installed to run tests"))
}

fn write(root: &Path, rel: &str, content: &str) {
    let p = root.join(rel);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, content).unwrap();
}

/// An app with one registered repository that already has a commit.
async fn app() -> (TempDir, TempDir, AppState, i64, PathBuf) {
    let g = git();
    let work = tempfile::tempdir().unwrap();
    repo::init(&g, work.path(), Some("main")).await.unwrap();
    let root = repo::discover(&g, work.path()).await.unwrap();

    write(&root, "README.md", "first\n");
    let r = Repo {
        git: &g,
        path: &root,
    };
    r.stage(&["README.md".to_string()]).await.unwrap();
    r.commit("Add a readme").await.unwrap();

    let home = tempfile::tempdir().unwrap();
    let state = AppState::new(home.path().join("data"), home.path().join("config")).unwrap();
    let id = state
        .db(|c| gitpilot_lib::db::add(c, &root.to_string_lossy(), "test-repo"))
        .unwrap()
        .id;

    (work, home, state, id, root)
}

fn data(reply: &Reply) -> serde_json::Value {
    assert!(reply.ok, "expected success, got: {}", reply.message);
    reply.data.clone().expect("a payload")
}

#[tokio::test]
async fn the_phone_sees_the_repositories_and_their_branch() {
    let (_w, _h, state, id, root) = app().await;
    write(&root, "notes.txt", "scratch\n");

    let reply = dispatch(&state, Command::List).await;

    let overview = data(&reply);
    assert!(!overview["computer"].as_str().unwrap_or_default().is_empty());
    let first = &overview["repos"].as_array().unwrap()[0];
    assert_eq!(first["id"].as_i64(), Some(id));
    assert_eq!(first["name"].as_str(), Some("test-repo"));
    assert_eq!(first["branch"].as_str(), Some("main"));
    assert_eq!(first["changed"].as_u64(), Some(1));
}

#[tokio::test]
async fn opening_a_repository_shows_files_and_recent_commits() {
    let (_w, _h, state, id, root) = app().await;
    write(&root, "notes.txt", "scratch\n");

    let reply = dispatch(&state, Command::Open { repo: id }).await;

    let detail = data(&reply);
    assert_eq!(detail["files"][0]["path"].as_str(), Some("notes.txt"));
    assert_eq!(
        detail["commits"][0]["subject"].as_str(),
        Some("Add a readme")
    );
    assert_eq!(detail["branch"].as_str(), Some("main"));
}

#[tokio::test]
async fn staging_and_committing_from_the_phone_works_like_a_click() {
    let (_w, _h, state, id, root) = app().await;
    write(&root, "notes.txt", "from the phone\n");

    let staged = dispatch(
        &state,
        Command::Stage {
            repo: id,
            paths: vec!["notes.txt".into()],
        },
    )
    .await;
    assert!(staged.ok, "{}", staged.message);
    assert_eq!(staged.message, "Staged 1 file");

    let committed = dispatch(
        &state,
        Command::Commit {
            repo: id,
            message: "Add notes from the phone".to_string(),
        },
    )
    .await;

    assert!(committed.ok, "{}", committed.message);
    let g = git();
    let r = Repo {
        git: &g,
        path: &root,
    };
    assert!(r.status().await.unwrap().files.is_empty());
}

#[tokio::test]
async fn unstaging_from_the_phone_works() {
    let (_w, _h, state, id, root) = app().await;
    write(&root, "notes.txt", "x\n");
    dispatch(
        &state,
        Command::Stage {
            repo: id,
            paths: vec!["notes.txt".into()],
        },
    )
    .await;

    let reply = dispatch(
        &state,
        Command::Unstage {
            repo: id,
            paths: vec!["notes.txt".into()],
        },
    )
    .await;

    assert!(reply.ok, "{}", reply.message);
    let g = git();
    let r = Repo {
        git: &g,
        path: &root,
    };
    let st = r.status().await.unwrap();
    assert_eq!(st.files[0].area, Area::Untracked);
}

#[tokio::test]
async fn committing_nothing_explains_itself_instead_of_staging_for_you() {
    let (_w, _h, state, id, root) = app().await;
    write(&root, "notes.txt", "never staged\n");

    let reply = dispatch(
        &state,
        Command::Commit {
            repo: id,
            message: "Should not happen".to_string(),
        },
    )
    .await;

    assert!(!reply.ok);
    assert_eq!(reply.kind, Some(ErrorKind::NothingToCommit));
    // The file is still untracked: a phone commit never stages on its own.
    let g = git();
    let r = Repo {
        git: &g,
        path: &root,
    };
    assert_eq!(r.status().await.unwrap().files.len(), 1);
}

#[tokio::test]
async fn a_push_without_the_confirmation_tap_is_refused() {
    let (_w, _h, state, id, _root) = app().await;

    let reply = dispatch(
        &state,
        Command::Push {
            repo: id,
            confirmed: false,
        },
    )
    .await;

    assert!(!reply.ok);
    assert!(
        reply.message.contains("confirmed on the phone"),
        "{}",
        reply.message
    );
}

#[tokio::test]
async fn a_phone_cannot_reach_outside_the_repository() {
    let (_w, _h, state, id, _root) = app().await;

    for path in ["../outside.txt", "/etc/passwd", "..\\\\windows\\\\system32"] {
        let reply = dispatch(
            &state,
            Command::Stage {
                repo: id,
                paths: vec![path.to_string()],
            },
        )
        .await;

        assert!(!reply.ok, "{path} was accepted");
    }
}

#[tokio::test]
async fn a_phone_cannot_reach_a_repository_that_isnt_registered() {
    let (_w, _h, state, _id, _root) = app().await;

    let reply = dispatch(&state, Command::Open { repo: 9999 }).await;

    assert!(!reply.ok);
}

#[tokio::test]
async fn a_sensitive_file_is_never_sent_to_the_phone() {
    let (_w, _h, state, id, root) = app().await;
    write(&root, ".env", "API_KEY=supersecret\n");

    let reply = dispatch(
        &state,
        Command::Diff {
            repo: id,
            path: ".env".to_string(),
            area: Area::Untracked,
        },
    )
    .await;

    assert!(!reply.ok);
    assert!(reply.message.contains("sensitive"), "{}", reply.message);
    let shown = format!("{reply:?}");
    assert!(!shown.contains("supersecret"), "the secret leaked: {shown}");
}

#[tokio::test]
async fn a_normal_diff_comes_through() {
    let (_w, _h, state, id, root) = app().await;
    write(&root, "README.md", "first\nsecond\n");

    let reply = dispatch(
        &state,
        Command::Diff {
            repo: id,
            path: "README.md".to_string(),
            area: Area::Unstaged,
        },
    )
    .await;

    let diff = data(&reply);
    let text = serde_json::to_string(&diff).unwrap();
    assert!(text.contains("second"), "{text}");
}

#[tokio::test]
async fn a_command_survives_the_round_trip_the_phone_actually_makes() {
    // Phone: seal a command. Computer: open it, run it, seal the answer. Phone: open the answer.
    let (_w, _h, state, id, _root) = app().await;
    let key = PairingKey::generate();
    let now = 1_763_300_000;

    let command = serde_json::to_vec(&Command::Open { repo: id }).unwrap();
    let sealed = crypto::seal(&key, "phone", 1, now, &command);
    let wire = serde_json::to_string(&sealed).unwrap();

    // Nothing readable crosses the relay.
    assert!(!wire.contains("open"));

    let received: crypto::Envelope = serde_json::from_str(&wire).unwrap();
    let plain = crypto::open(&key, &received, "phone", &mut ReplayGuard::new(), now).unwrap();
    let cmd: Command = serde_json::from_slice(&plain).unwrap();
    let reply = dispatch(&state, cmd).await;

    let answer = crypto::seal(
        &key,
        "phone~pc",
        1,
        now,
        &serde_json::to_vec(&reply).unwrap(),
    );
    let back = crypto::open(&key, &answer, "phone~pc", &mut ReplayGuard::new(), now).unwrap();
    let parsed: serde_json::Value = serde_json::from_slice(&back).unwrap();

    assert_eq!(parsed["ok"].as_bool(), Some(true));
    assert_eq!(parsed["data"]["branch"].as_str(), Some("main"));
}

// ---------------------------------------------------------------------------------------------
// The whole sealed path, as the listening loop runs it.
//
// `dispatch` above says a command does the right thing; these say that only a genuine command
// ever reaches it. Everything goes through `service::handle_sealed`, which is what the loop calls
// once it has a device's key -- so the checks, the sequence bookkeeping and the sealed answer are
// all exercised together, the way a real phone meets them.
// ---------------------------------------------------------------------------------------------

/// Pairs a device the way `pair_start` would, minus the keychain and the relay.
///
/// Nothing here needs either: the key is handed straight to `handle_sealed`, so these tests leave
/// nothing behind in the developer's keychain and run the same on a headless CI machine.
fn pair(state: &AppState, name: &str) -> (RemoteDevice, PairingKey) {
    let key = PairingKey::generate();
    let device = RemoteDevice {
        id: key.device_id(),
        name: name.to_string(),
        channel_id: key.channel_id(),
        paired_at: service::now(),
        last_seen: None,
        seq_in: 0,
        seq_out: 0,
        // As `pair_start` leaves it: reading allowed, everything that writes still to be asked.
        allow: Default::default(),
    };
    let record = device.clone();
    state
        .update_settings(|s| {
            s.remote.enabled = true;
            s.remote.devices.push(record);
        })
        .unwrap();
    (device, key)
}

/// Grants one kind of command, as "Always allow" in the dialog would, and hands back the record
/// the listening loop would read next.
/// Turns one switch off for a device, the way Settings does.
fn deny(state: &AppState, device: &RemoteDevice, need: Need) -> RemoteDevice {
    let id = device.id.clone();
    state
        .update_settings(|s| {
            if let Some(d) = s.remote.devices.iter_mut().find(|d| d.id == id) {
                need.set(&mut d.allow, false);
            }
        })
        .unwrap();
    seen_device(state, &device.id).unwrap()
}

fn allow(state: &AppState, device: &RemoteDevice, need: Need) -> RemoteDevice {
    let id = device.id.clone();
    state
        .update_settings(|s| {
            if let Some(d) = s.remote.devices.iter_mut().find(|d| d.id == id) {
                need.grant(&mut d.allow);
            }
        })
        .unwrap();
    seen_device(state, &device.id).unwrap()
}

/// What the phone puts on the relay.
fn phone_sends(key: &PairingKey, device: &str, seq: u64, ts: i64, body: &[u8]) -> String {
    serde_json::to_string(&crypto::seal(key, device, seq, ts, body)).unwrap()
}

fn command_wire(key: &PairingKey, device: &str, seq: u64, ts: i64, cmd: &Command) -> String {
    phone_sends(key, device, seq, ts, &serde_json::to_vec(cmd).unwrap())
}

/// What the phone makes of the answer: it must open under the computer's identity, not its own.
fn phone_reads(key: &PairingKey, device: &str, wire: &str) -> serde_json::Value {
    let env: crypto::Envelope = serde_json::from_str(wire).unwrap();
    let plain = crypto::open(
        key,
        &env,
        &service::pc_id(device),
        &mut ReplayGuard::new(),
        service::now(),
    )
    .expect("the phone must be able to open the answer");
    serde_json::from_slice(&plain).unwrap()
}

fn seen_device(state: &AppState, id: &str) -> Option<RemoteDevice> {
    state
        .settings()
        .remote
        .devices
        .into_iter()
        .find(|d| d.id == id)
}

#[tokio::test]
async fn a_sealed_command_is_opened_run_and_answered() {
    let (_w, _h, state, id, _root) = app().await;
    let (device, key) = pair(&state, "Pixel");
    let now = service::now();

    let wire = command_wire(&key, &device.id, 1, now, &Command::Open { repo: id });
    let answer = service::handle_sealed(&state, &device, &key, &wire)
        .await
        .expect("a genuine command is answered");

    let reply = phone_reads(&key, &device.id, &answer);
    assert_eq!(reply["ok"].as_bool(), Some(true));
    assert_eq!(reply["data"]["branch"].as_str(), Some("main"));
    // And the device record now knows it was heard from, which is what Settings shows.
    let after = seen_device(&state, &device.id).unwrap();
    assert_eq!(after.seq_in, 1);
    assert_eq!(after.seq_out, 1);
    assert!(after.last_seen.is_some());
}

#[tokio::test]
async fn a_replayed_command_is_ignored_and_the_work_never_happens_twice() {
    // The dangerous case: someone who recorded a commit off the relay posts it again.
    let (_w, _h, state, id, root) = app().await;
    let (device, key) = pair(&state, "Pixel");
    // Committing is already allowed here: what is under test is the resend, not the question.
    let device = allow(&state, &device, Need::Commit);
    let now = service::now();
    write(&root, "notes.txt", "from the phone\n");
    dispatch(
        &state,
        Command::Stage {
            repo: id,
            paths: vec!["notes.txt".into()],
        },
    )
    .await;

    let wire = command_wire(
        &key,
        &device.id,
        1,
        now,
        &Command::Commit {
            repo: id,
            message: "Add notes from the phone".to_string(),
        },
    );
    let first = service::handle_sealed(&state, &device, &key, &wire).await;
    let replayed = service::handle_sealed(&state, &device, &key, &wire).await;

    assert!(first.is_some());
    // The identical envelope gets the identical answer back, rather than the work happening a
    // second time. That is what makes it safe for a phone that heard nothing to simply resend.
    assert_eq!(replayed, first, "a resend was not answered from memory");
    let g = git();
    let r = Repo {
        git: &g,
        path: &root,
    };
    let subjects: Vec<String> = r
        .log(&gitpilot_lib::git::log::LogQuery {
            rev: None,
            skip: 0,
            limit: 20,
            search: None,
            path: None,
            content: None,
            regex: false,
            since: None,
            until: None,
        })
        .await
        .unwrap()
        .commits
        .into_iter()
        .map(|c| c.subject)
        .collect();
    assert_eq!(
        subjects
            .iter()
            .filter(|s| *s == "Add notes from the phone")
            .count(),
        1,
        "the commit happened twice: {subjects:?}"
    );
}

#[tokio::test]
async fn a_command_sealed_with_another_key_is_ignored() {
    let (_w, _h, state, id, _root) = app().await;
    let (device, key) = pair(&state, "Pixel");
    let impostor = PairingKey::generate();

    let wire = command_wire(
        &impostor,
        &device.id,
        1,
        service::now(),
        &Command::Open { repo: id },
    );

    assert!(service::handle_sealed(&state, &device, &key, &wire)
        .await
        .is_none());
}

#[tokio::test]
async fn a_phone_whose_clock_is_badly_wrong_is_ignored_but_a_slow_one_is_not() {
    // Known issue #15: only the five-minute window was unit-tested. This is it at the service
    // level, both ways round -- a phone that is behind and a phone that is ahead.
    let (_w, _h, state, id, _root) = app().await;
    let (device, key) = pair(&state, "Pixel");
    let now = service::now();

    for (seq, skew) in [(1, -600), (2, 600)] {
        let wire = command_wire(
            &key,
            &device.id,
            seq,
            now + skew,
            &Command::Open { repo: id },
        );
        assert!(
            service::handle_sealed(&state, &device, &key, &wire)
                .await
                .is_none(),
            "a clock {skew} seconds out was accepted"
        );
    }

    // Four minutes out is a phone that never syncs its time, not an attack.
    let wire = command_wire(&key, &device.id, 3, now - 240, &Command::Open { repo: id });
    assert!(service::handle_sealed(&state, &device, &key, &wire)
        .await
        .is_some());
}

#[tokio::test]
async fn a_changed_envelope_is_ignored() {
    let (_w, _h, state, id, _root) = app().await;
    let (device, key) = pair(&state, "Pixel");
    let wire = command_wire(
        &key,
        &device.id,
        1,
        service::now(),
        &Command::Open { repo: id },
    );

    // The relay could try either: moving the message to a new sequence number, or editing it.
    let renumbered = wire.replace("\"seq\":1", "\"seq\":2");
    assert_ne!(renumbered, wire);
    assert!(service::handle_sealed(&state, &device, &key, &renumbered)
        .await
        .is_none());

    let mut env: crypto::Envelope = serde_json::from_str(&wire).unwrap();
    env.ct = format!("{}AA", &env.ct[..env.ct.len() - 2]);
    let edited = serde_json::to_string(&env).unwrap();
    assert!(service::handle_sealed(&state, &device, &key, &edited)
        .await
        .is_none());
}

#[tokio::test]
async fn two_paired_devices_cannot_be_used_against_each_other() {
    // Known issue #15: several computers in one phone app, and several phones on one computer.
    // Each pairing has its own key, channel and device id, so a message from one is nothing to
    // the other -- even though both are paired with this computer.
    let (_w, _h, state, id, _root) = app().await;
    let (phone, phone_key) = pair(&state, "Pixel");
    let (tablet, tablet_key) = pair(&state, "Tablet");

    assert_ne!(phone.id, tablet.id);
    assert_ne!(phone.channel_id, tablet.channel_id);

    let from_phone = command_wire(
        &phone_key,
        &phone.id,
        1,
        service::now(),
        &Command::Open { repo: id },
    );

    // Same message, offered as if it had come in on the tablet's channel.
    assert!(
        service::handle_sealed(&state, &tablet, &tablet_key, &from_phone)
            .await
            .is_none()
    );
    // The phone's own channel still works, and the tablet's is untouched.
    assert!(
        service::handle_sealed(&state, &phone, &phone_key, &from_phone)
            .await
            .is_some()
    );
    assert_eq!(seen_device(&state, &tablet.id).unwrap().seq_in, 0);
}

#[tokio::test]
async fn a_command_from_a_device_that_was_removed_is_ignored() {
    // Re-pairing after Remove: the old key must be worth nothing, and this never reaches the
    // keychain, because the device is gone from settings first.
    let (_w, _h, state, id, _root) = app().await;
    let (device, key) = pair(&state, "Pixel");
    state
        .update_settings(|s| s.remote.devices.retain(|d| d.id != device.id))
        .unwrap();

    let wire = command_wire(
        &key,
        &device.id,
        1,
        service::now(),
        &Command::Open { repo: id },
    );

    assert!(service::handle_envelope(&state, &device.id, &wire)
        .await
        .is_none());
}

#[tokio::test]
async fn re_pairing_gives_a_completely_different_channel() {
    // So removing a phone and pairing it again cannot be eavesdropped on by whoever held the old
    // key, and the relay sees an unrelated channel.
    let first = PairingKey::generate();
    let second = PairingKey::generate();

    assert_ne!(first.channel_id(), second.channel_id());
    assert_ne!(first.device_id(), second.device_id());
    assert_ne!(first.pc_secret(), second.pc_secret());
    assert_ne!(first.phone_secret(), second.phone_secret());
}

#[tokio::test]
async fn a_newer_phone_asking_for_something_this_build_lacks_is_told_so() {
    let (_w, _h, state, _id, _root) = app().await;
    let (device, key) = pair(&state, "Pixel");

    let wire = phone_sends(
        &key,
        &device.id,
        1,
        service::now(),
        br#"{"cmd":"teleport","repo":1}"#,
    );
    let answer = service::handle_sealed(&state, &device, &key, &wire)
        .await
        .expect("an unknown command still gets an answer");

    let reply = phone_reads(&key, &device.id, &answer);
    assert_eq!(reply["ok"].as_bool(), Some(false));
    assert!(
        reply["message"]
            .as_str()
            .unwrap_or_default()
            .contains("doesn't understand"),
        "{reply}"
    );
}

#[tokio::test]
async fn garbage_on_the_channel_is_dropped_without_an_answer() {
    // Anyone can post to a relay channel; nothing that isn't an envelope should cost us a reply.
    let (_w, _h, state, _id, _root) = app().await;
    let (device, key) = pair(&state, "Pixel");

    for body in ["", "{}", "not json at all", r#"{"v":1,"id":"x"}"#] {
        assert!(
            service::handle_sealed(&state, &device, &key, body)
                .await
                .is_none(),
            "{body:?} was answered"
        );
    }
}

#[tokio::test]
async fn forget_this_computer_is_answered_before_the_key_is_thrown_away() {
    // Otherwise the phone taps Forget and never hears anything, so it can't tell whether it
    // worked. The answer is sealed first, then the pairing goes.
    let (_w, _h, state, _id, _root) = app().await;
    let (device, key) = pair(&state, "Pixel");

    let wire = command_wire(&key, &device.id, 1, service::now(), &Command::Unpair);
    let answer = service::handle_sealed(&state, &device, &key, &wire)
        .await
        .expect("Forget must be answered");

    let reply = phone_reads(&key, &device.id, &answer);
    assert_eq!(reply["ok"].as_bool(), Some(true));
    assert!(
        reply["message"]
            .as_str()
            .unwrap_or_default()
            .contains("forgotten"),
        "{reply}"
    );
}

// ---------------------------------------------------------------------------------------------
// What a device is allowed to do (0.8.0).
//
// A paired device can read as much as it likes. Anything that writes -- commit, pull, push -- is
// put to the person at the computer the first time, and refused if nobody says yes. Everything a
// device does is written down, and nothing can be asked for faster than a person could want it.
// ---------------------------------------------------------------------------------------------

/// Answers the first question that appears, the way the user would.
///
/// Polls rather than waits on an event, because the question is raised by the command we are
/// running at the same time; both futures hold the same `&AppState`.
async fn answer_the_question(state: &AppState, decision: Decision) -> PendingApproval {
    for _ in 0..400 {
        if let Some(asked) = state.approvals_pending().first().cloned() {
            assert!(state.approval_answer(&asked.id, decision));
            return asked;
        }
        tokio::time::sleep(std::time::Duration::from_millis(5)).await;
    }
    panic!("nothing was ever asked on the computer");
}

/// Stages a file so there is something to commit, and returns the sealed commit command.
async fn ready_to_commit(
    state: &AppState,
    id: i64,
    root: &Path,
    device: &RemoteDevice,
    key: &PairingKey,
    seq: u64,
) -> String {
    write(root, &format!("notes-{seq}.txt"), "from the phone\n");
    dispatch(
        state,
        Command::Stage {
            repo: id,
            paths: vec![format!("notes-{seq}.txt")],
        },
    )
    .await;
    command_wire(
        key,
        &device.id,
        seq,
        service::now(),
        &Command::Commit {
            repo: id,
            message: format!("Commit {seq} from the phone"),
        },
    )
}

#[tokio::test]
async fn a_commit_from_a_phone_is_put_to_the_person_at_the_computer() {
    let (_w, _h, state, id, root) = app().await;
    let (device, key) = pair(&state, "Pixel");
    let wire = ready_to_commit(&state, id, &root, &device, &key, 1).await;

    let (answer, asked) = tokio::join!(
        service::handle_sealed(&state, &device, &key, &wire),
        answer_the_question(&state, Decision::Once),
    );

    // The question names the device, what it wants and which repository -- enough to decide
    // without going and looking.
    assert_eq!(asked.device_name, "Pixel");
    assert_eq!(asked.need, Need::Commit);
    assert_eq!(asked.repo.as_deref(), Some("test-repo"));
    assert!(asked.asking.contains("Pixel"), "{}", asked.asking);
    assert!(asked.asking.contains("commit"), "{}", asked.asking);

    let reply = phone_reads(&key, &device.id, &answer.expect("an answer"));
    assert_eq!(reply["ok"].as_bool(), Some(true), "{reply}");
    // "Allow once" does not tick anything: the next commit asks again.
    assert!(!seen_device(&state, &device.id).unwrap().allow.commit);
}

#[tokio::test]
async fn always_allow_means_it_is_asked_once_and_not_again() {
    let (_w, _h, state, id, root) = app().await;
    let (device, key) = pair(&state, "Pixel");

    let first = ready_to_commit(&state, id, &root, &device, &key, 1).await;
    let (answered, _) = tokio::join!(
        service::handle_sealed(&state, &device, &key, &first),
        answer_the_question(&state, Decision::Always),
    );
    assert_eq!(
        phone_reads(&key, &device.id, &answered.unwrap())["ok"].as_bool(),
        Some(true)
    );
    assert!(seen_device(&state, &device.id).unwrap().allow.commit);

    // The record the loop uses is re-read from settings each pass, so the second commit carries
    // the permission the user just gave -- and nothing is asked.
    let record = seen_device(&state, &device.id).unwrap();
    let second = ready_to_commit(&state, id, &root, &record, &key, 2).await;
    let reply = service::handle_sealed(&state, &record, &key, &second).await;

    assert!(state.approvals_pending().is_empty(), "it asked again");
    assert_eq!(
        phone_reads(&key, &device.id, &reply.unwrap())["ok"].as_bool(),
        Some(true)
    );
}

#[tokio::test]
async fn saying_no_on_the_computer_stops_the_command() {
    let (_w, _h, state, id, root) = app().await;
    let (device, key) = pair(&state, "Pixel");
    let wire = ready_to_commit(&state, id, &root, &device, &key, 1).await;

    let (answer, _) = tokio::join!(
        service::handle_sealed(&state, &device, &key, &wire),
        answer_the_question(&state, Decision::Refuse),
    );

    let reply = phone_reads(
        &key,
        &device.id,
        &answer.expect("a refusal is still answered"),
    );
    assert_eq!(reply["ok"].as_bool(), Some(false));
    assert_eq!(reply["kind"].as_str(), Some("permissionDenied"));
    // And it really didn't happen: the file is still staged, not committed.
    let g = git();
    let r = Repo {
        git: &g,
        path: &root,
    };
    assert!(!r.status().await.unwrap().files.is_empty());
}

#[tokio::test]
async fn nobody_at_the_computer_means_no() {
    // The feature must not quietly do something an hour later because the user walked past.
    let (_w, _h, state, _id, _root) = app().await;
    let (device, _key) = pair(&state, "Pixel");

    let verdict = approval::check_within(
        &state,
        &device,
        Need::Push,
        Some("test-repo".to_string()),
        std::time::Duration::from_millis(30),
    )
    .await;

    match verdict {
        approval::Verdict::Refused(why) => {
            assert!(why.contains("Nobody confirmed"), "{why}");
            assert!(why.contains("Remote control"), "{why}");
        }
        other => panic!("a command ran with nobody to allow it: {other:?}"),
    }
    // And the question is not left lying around for the next person to answer by accident.
    assert!(state.approvals_pending().is_empty());
}

#[tokio::test]
async fn reading_is_never_put_to_the_user() {
    let (_w, _h, state, id, _root) = app().await;
    let (device, key) = pair(&state, "Pixel");

    for (seq, cmd) in [
        (1, Command::List),
        (2, Command::Open { repo: id }),
        (
            3,
            Command::Diff {
                repo: id,
                path: "README.md".to_string(),
                area: Area::Unstaged,
            },
        ),
    ] {
        let wire = command_wire(&key, &device.id, seq, service::now(), &cmd);
        assert!(
            service::handle_sealed(&state, &device, &key, &wire)
                .await
                .is_some(),
            "{} was not answered",
            cmd.name()
        );
        assert!(
            state.approvals_pending().is_empty(),
            "{} asked for permission",
            cmd.name()
        );
    }
}

#[tokio::test]
async fn a_device_cannot_keep_this_computer_busy() {
    // A stuck button, or a stolen key: a device gets a budget per minute, and the commands that
    // write get a smaller one.
    let (_w, _h, state, id, root) = app().await;
    let (device, key) = pair(&state, "Pixel");
    write(&root, "notes.txt", "x\n");
    let now = service::now();

    let mut refusals = 0;
    for seq in 1..=(gitpilot_lib::remote::guard::MAX_CHANGES_PER_MINUTE as u64 + 3) {
        let wire = command_wire(
            &key,
            &device.id,
            seq,
            now,
            &Command::Stage {
                repo: id,
                paths: vec!["notes.txt".into()],
            },
        );
        let reply = phone_reads(
            &key,
            &device.id,
            &service::handle_sealed(&state, &device, &key, &wire)
                .await
                .expect("every command is answered, refused or not"),
        );
        if reply["kind"].as_str() == Some("permissionDenied") {
            refusals += 1;
            assert!(
                reply["message"]
                    .as_str()
                    .unwrap_or_default()
                    .contains("Too many"),
                "{reply}"
            );
        }
    }

    assert_eq!(refusals, 3, "the limit let too much through");
}

#[tokio::test]
async fn what_a_device_did_is_written_down() {
    let (_w, _h, state, id, root) = app().await;
    let (device, key) = pair(&state, "Pixel");
    write(&root, "notes.txt", "x\n");

    for (seq, cmd) in [
        (1, Command::List),
        (
            2,
            Command::Stage {
                repo: id,
                paths: vec!["notes.txt".into()],
            },
        ),
    ] {
        let wire = command_wire(&key, &device.id, seq, service::now(), &cmd);
        service::handle_sealed(&state, &device, &key, &wire).await;
    }

    let log = state
        .db(|c| gitpilot_lib::db::remote_activity_list(c, 20))
        .unwrap();

    assert_eq!(log.len(), 2);
    assert_eq!(log[0].command, "stage");
    assert_eq!(log[0].device_name, "Pixel");
    assert_eq!(log[0].repo.as_deref(), Some("test-repo"));
    assert_eq!(log[0].outcome, "ok");
    assert_eq!(log[1].command, "list");
    // The log says what happened, never what was in it.
    let all = format!("{log:?}");
    assert!(
        !all.contains("notes.txt"),
        "the log kept a file path: {all}"
    );
}

#[tokio::test]
async fn a_refusal_is_written_down_too() {
    let (_w, _h, state, id, root) = app().await;
    let (device, key) = pair(&state, "Pixel");
    let wire = ready_to_commit(&state, id, &root, &device, &key, 1).await;

    let _ = tokio::join!(
        service::handle_sealed(&state, &device, &key, &wire),
        answer_the_question(&state, Decision::Refuse),
    );

    let log = state
        .db(|c| gitpilot_lib::db::remote_activity_list(c, 20))
        .unwrap();
    let commit = log
        .iter()
        .find(|e| e.command == "commit")
        .expect("the commit");
    assert_eq!(commit.outcome, "refused");
}

#[tokio::test]
async fn a_switch_turned_off_refuses_at_once_instead_of_asking() {
    // Remote control is for when nobody is at the desk, so every kind of command is a switch.
    // Turning off one of the four that are on by default is an answer the user has already given:
    // it must come back as a refusal immediately, not sit for thirty seconds waiting for a dialog
    // nobody is there to answer.
    let (_w, _h, state, id, _root) = app().await;
    let (device, key) = pair(&state, "Lent phone");
    let device = deny(&state, &device, Need::Read);
    let now = service::now();

    let wire = command_wire(&key, &device.id, 1, now, &Command::List);
    let started = std::time::Instant::now();
    let answer = service::handle_sealed(&state, &device, &key, &wire)
        .await
        .expect("a refusal is still an answer");
    let reply = phone_reads(&key, &device.id, &answer);

    assert_eq!(reply["ok"], serde_json::json!(false));
    let message = reply["message"].as_str().unwrap_or_default();
    assert!(message.contains("Turned off"), "{message}");
    assert!(message.contains("Remote control"), "{message}");
    assert!(
        started.elapsed() < std::time::Duration::from_secs(5),
        "it waited for someone to answer instead of refusing on the spot"
    );

    // The other switches are untouched: opening a repository is a different permission.
    let fresh = seen_device(&state, &device.id).unwrap();
    assert!(!fresh.allow.read);
    assert!(fresh.allow.diff && fresh.allow.stage && fresh.allow.fetch);

    // Turning it back on makes the same command work.
    let device = allow(&state, &fresh, Need::Read);
    let wire = command_wire(&key, &device.id, 2, now, &Command::Open { repo: id });
    let answer = service::handle_sealed(&state, &device, &key, &wire)
        .await
        .unwrap();
    assert_eq!(
        phone_reads(&key, &device.id, &answer)["ok"],
        serde_json::json!(true)
    );
}
