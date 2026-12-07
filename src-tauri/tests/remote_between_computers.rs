//! One GitPilot driving another, all the way through a post box.
//!
//! The pieces are tested on their own elsewhere: the envelope in `remote::crypto`, the relay
//! client in `remote::relay`, what a command does in `remote_control.rs`. This is the whole thing
//! joined up -- a `Controller` on one side, `service::handle_sealed` on the other, and between
//! them a stand-in relay that behaves like the real one: two mailboxes, a secret for each end, and
//! no idea what it is carrying.
//!
//! It is also the answer to "does a computer get anything a phone doesn't?". It doesn't: the same
//! commands, the same sealed envelopes, and the same rules on the far machine.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, Once};

use gitpilot_lib::git::locate::locate_git;
use gitpilot_lib::git::repo::{self, Repo};
use gitpilot_lib::git::Git;
use gitpilot_lib::remote::control::{key_from_code, Controller};
use gitpilot_lib::remote::crypto::PairingKey;
use gitpilot_lib::remote::dispatch::Command;
use gitpilot_lib::remote::service;
use gitpilot_lib::settings::RemoteDevice;
use gitpilot_lib::state::AppState;
use tempfile::TempDir;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

static ENV: Once = Once::new();

fn git() -> Git {
    ENV.call_once(|| {
        let dir = std::env::temp_dir().join(format!("gitpilot-between-{}", std::process::id()));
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
    Git::new(locate_git(None).expect("git must be installed to run tests"))
}

/// The far computer: one registered repository with a commit in it.
async fn far_computer() -> (TempDir, TempDir, AppState, i64, PathBuf) {
    let g = git();
    let work = tempfile::tempdir().unwrap();
    repo::init(&g, work.path(), Some("main")).await.unwrap();
    let root = repo::discover(&g, work.path()).await.unwrap();
    std::fs::write(root.join("README.md"), "first\n").unwrap();
    let r = Repo {
        git: &g,
        path: &root,
    };
    r.stage(&["README.md".to_string()]).await.unwrap();
    r.commit("Add a readme").await.unwrap();

    let home = tempfile::tempdir().unwrap();
    let state = AppState::new(home.path().join("data"), home.path().join("config")).unwrap();
    let id = state
        .db(|c| gitpilot_lib::db::add(c, &root.to_string_lossy(), "far-repo"))
        .unwrap()
        .id;
    (work, home, state, id, root)
}

/// A stand-in for the relay: two mailboxes per channel, one secret for each end, and nothing
/// readable. Deliberately not a mock of our client -- it speaks HTTP, so the real client's URLs,
/// query strings and status codes are all exercised.
#[derive(Default)]
struct Mailboxes {
    /// Posted by the end holding the phone's secret; drained by the computer's.
    to_pc: VecDeque<String>,
    /// The other way round.
    to_phone: VecDeque<String>,
}

struct Stub {
    base: String,
    boxes: Arc<Mutex<Mailboxes>>,
}

async fn stub_relay(pc_secret: String, phone_secret: String) -> Stub {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let boxes = Arc::new(Mutex::new(Mailboxes::default()));
    let held = boxes.clone();

    tokio::spawn(async move {
        loop {
            let Ok((mut sock, _)) = listener.accept().await else {
                return;
            };
            let boxes = held.clone();
            let (pc, phone) = (pc_secret.clone(), phone_secret.clone());
            tokio::spawn(async move {
                let mut raw = Vec::new();
                let mut buf = [0u8; 4096];
                // Read until the headers are complete, then whatever the body says it is.
                loop {
                    let n = sock.read(&mut buf).await.unwrap_or(0);
                    if n == 0 {
                        break;
                    }
                    raw.extend_from_slice(&buf[..n]);
                    let text = String::from_utf8_lossy(&raw).to_string();
                    if let Some((head, body)) = text.split_once("\r\n\r\n") {
                        let want: usize = head
                            .lines()
                            .find_map(|l| {
                                l.to_ascii_lowercase()
                                    .strip_prefix("content-length:")
                                    .map(|v| v.trim().parse().unwrap_or(0))
                            })
                            .unwrap_or(0);
                        if body.len() >= want {
                            break;
                        }
                    }
                }
                let text = String::from_utf8_lossy(&raw).to_string();
                let (head, body) = text.split_once("\r\n\r\n").unwrap_or((text.as_str(), ""));
                let line = head.lines().next().unwrap_or_default().to_string();

                let answer = if line.contains("/remote/register") {
                    r#"{"ok":true,"id":"c","secret":"s","peerSecret":"p","restored":false}"#
                        .to_string()
                } else if line.contains("/remote/send") {
                    let sent: serde_json::Value = serde_json::from_str(body).unwrap_or_default();
                    let secret = sent["secret"].as_str().unwrap_or_default().to_string();
                    let envelope = sent["body"].as_str().unwrap_or_default().to_string();
                    let mut m = boxes.lock().unwrap();
                    // Each end writes into the mailbox the other one drains.
                    if secret == phone {
                        m.to_pc.push_back(envelope);
                    } else if secret == pc {
                        m.to_phone.push_back(envelope);
                    }
                    r#"{"ok":true}"#.to_string()
                } else if line.contains("/remote/poll") {
                    let mine = if line.contains(&phone) {
                        let mut m = boxes.lock().unwrap();
                        std::mem::take(&mut m.to_phone)
                    } else {
                        let mut m = boxes.lock().unwrap();
                        std::mem::take(&mut m.to_pc)
                    };
                    let messages: Vec<serde_json::Value> = mine
                        .into_iter()
                        .enumerate()
                        .map(|(i, body)| serde_json::json!({ "n": i + 1, "body": body }))
                        .collect();
                    serde_json::json!({ "ok": true, "last": messages.len(), "messages": messages })
                        .to_string()
                } else {
                    r#"{"ok":true,"enabled":true,"channels":1}"#.to_string()
                };

                let res = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{answer}",
                    answer.len()
                );
                let _ = sock.write_all(res.as_bytes()).await;
                let _ = sock.flush().await;
            });
        }
    });

    Stub { base, boxes }
}

/// Pairs a device on the far computer, as `pair_start` would, and grants `allow`.
fn pair_on(
    state: &AppState,
    key: &PairingKey,
    name: &str,
    allow: gitpilot_lib::settings::RemoteAllow,
) -> RemoteDevice {
    let device = RemoteDevice {
        id: key.device_id(),
        name: name.to_string(),
        channel_id: key.channel_id(),
        paired_at: service::now(),
        last_seen: None,
        seq_in: 0,
        seq_out: 0,
        allow,
    };
    let record = device.clone();
    state
        .update_settings(|s| {
            s.remote.enabled = true;
            s.remote.devices.push(record);
        })
        .unwrap();
    device
}

/// The far computer's listening loop, as far as this test needs it: take what is waiting, answer
/// it, put the answer back. One pass, driven by the test rather than a timer.
async fn far_computer_answers(
    stub: &Stub,
    state: &AppState,
    record: &RemoteDevice,
    key: &PairingKey,
) -> usize {
    let waiting: Vec<String> = {
        let mut m = stub.boxes.lock().unwrap();
        std::mem::take(&mut m.to_pc).into_iter().collect()
    };
    let mut answered = 0;
    for body in waiting {
        if let Some(reply) = service::handle_sealed(state, record, key, &body).await {
            stub.boxes.lock().unwrap().to_phone.push_back(reply);
            answered += 1;
        }
    }
    answered
}

#[tokio::test]
async fn one_computer_can_see_another_computers_repositories() {
    let (_w, _h, state, id, _root) = far_computer().await;
    let key = PairingKey::generate();
    let stub = stub_relay(key.pc_secret(), key.phone_secret()).await;
    let record = pair_on(&state, &key, "Laptop", Default::default());

    // This end: the pairing code is all it is given, exactly as the phone app is.
    let here = Controller::new(&stub.base, key_from_code(&key.to_b64()).unwrap()).unwrap();

    let asked = Command::Open { repo: id };
    let (reply, answered) = tokio::join!(here.run(&asked, 1), async {
        // The far computer gets to it a moment later, as a real poll would.
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        far_computer_answers(&stub, &state, &record, &key).await
    });

    assert_eq!(answered, 1);
    let reply = reply.expect("the far computer answered");
    assert!(reply.ok, "{}", reply.message);
    let data = reply.data.expect("a payload");
    assert_eq!(data["branch"].as_str(), Some("main"));
    assert_eq!(data["name"].as_str(), Some("far-repo"));
    assert_eq!(data["commits"][0]["subject"].as_str(), Some("Add a readme"));
}

#[tokio::test]
async fn nothing_readable_passes_through_the_relay() {
    let (_w, _h, state, id, _root) = far_computer().await;
    let key = PairingKey::generate();
    let stub = stub_relay(key.pc_secret(), key.phone_secret()).await;
    let record = pair_on(&state, &key, "Laptop", Default::default());
    let here = Controller::new(&stub.base, key.clone()).unwrap();

    let asked = Command::Open { repo: id };
    let (_, _) = tokio::join!(here.run(&asked, 1), async {
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        // What the relay held, before it was handed on.
        let seen = {
            let m = stub.boxes.lock().unwrap();
            format!("{:?}{:?}", m.to_pc, m.to_phone)
        };
        assert!(!seen.is_empty(), "nothing was posted");
        for word in ["open", "far-repo", "README", "main"] {
            assert!(!seen.contains(word), "the relay could read {word}: {seen}");
        }
        far_computer_answers(&stub, &state, &record, &key).await
    });
}

#[tokio::test]
async fn a_computer_is_allowed_no_more_than_a_phone() {
    // The far machine's permissions are what decide, and they are per pairing -- not per kind of
    // client. Committing is granted here; pushing is not, and nothing on this side can change that.
    let (_w, _h, state, id, root) = far_computer().await;
    let key = PairingKey::generate();
    let stub = stub_relay(key.pc_secret(), key.phone_secret()).await;
    let record = pair_on(
        &state,
        &key,
        "Laptop",
        gitpilot_lib::settings::RemoteAllow {
            commit: true,
            pull: false,
            push: false,
        },
    );
    std::fs::write(root.join("notes.txt"), "from the other computer\n").unwrap();
    let here = Controller::new(&stub.base, key.clone()).unwrap();

    // Stage, then commit: both go the whole way round.
    for (seq, command) in [
        (
            1,
            Command::Stage {
                repo: id,
                paths: vec!["notes.txt".to_string()],
            },
        ),
        (
            2,
            Command::Commit {
                repo: id,
                message: "Committed from the other computer".to_string(),
            },
        ),
    ] {
        let (reply, _) = tokio::join!(here.run(&command, seq), async {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
            far_computer_answers(&stub, &state, &record, &key).await
        });
        let reply = reply.expect("an answer");
        assert!(reply.ok, "{}: {}", command.name(), reply.message);
    }

    let g = git();
    let r = Repo {
        git: &g,
        path: Path::new(&root),
    };
    assert!(
        r.status().await.unwrap().files.is_empty(),
        "the commit didn't happen"
    );
}

#[tokio::test]
async fn a_computer_that_isnt_listening_says_so_rather_than_hanging() {
    let key = PairingKey::generate();
    // A relay that takes the command and never produces an answer: the far machine is off.
    let stub = stub_relay(key.pc_secret(), key.phone_secret()).await;
    let here = Controller::new(&stub.base, key).unwrap();

    let asked = Command::List;
    let error = tokio::time::timeout(std::time::Duration::from_secs(60), here.run(&asked, 1))
        .await
        .expect("it must give up on its own")
        .expect_err("there was nobody to answer");

    assert!(error.message.contains("didn't answer"), "{}", error.message);
    assert!(
        error.message.contains("remote control"),
        "{}",
        error.message
    );
}
