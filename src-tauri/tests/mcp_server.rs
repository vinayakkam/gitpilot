//! `gitpilot mcp`, spoken to the way Claude Code and OpenCode speak to it: one JSON-RPC message
//! per line, against a real registry and a real temporary repository.

use std::path::{Path, PathBuf};
use std::sync::Once;

use gitpilot_lib::git::locate::locate_git;
use gitpilot_lib::git::{repo, Git, Repo};
use gitpilot_lib::mcp::handle_line;
use gitpilot_lib::state::AppState;
use serde_json::{json, Value};
use tempfile::TempDir;

static ENV: Once = Once::new();

fn setup_env() {
    ENV.call_once(|| {
        let dir = std::env::temp_dir().join(format!("gitpilot-mcp-home-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let cfg = dir.join("gitconfig");
        std::fs::write(
            &cfg,
            "[user]\n\tname = Test User\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n",
        )
        .unwrap();
        std::env::set_var("GIT_CONFIG_GLOBAL", &cfg);
        std::env::set_var("GIT_CONFIG_NOSYSTEM", "1");
        std::env::set_var("XDG_DATA_HOME", dir.join("xdg-data"));
    });
}

fn write(root: &Path, rel: &str, content: &str) {
    let p = root.join(rel);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, content).unwrap();
}

struct World {
    _repo: TempDir,
    _app: TempDir,
    root: PathBuf,
    state: AppState,
    id: i64,
}

/// A registry with one repository in it: two commits, one unstaged edit, one staged new file,
/// and an untracked `.env`.
async fn world() -> World {
    setup_env();
    let g = Git::new(locate_git(None).expect("git must be installed to run tests"));
    let dir = tempfile::tempdir().unwrap();
    repo::init(&g, dir.path(), Some("main")).await.unwrap();
    let root = repo::discover(&g, dir.path()).await.unwrap();
    let r = Repo {
        git: &g,
        path: &root,
    };
    write(&root, "src/lib.rs", "pub fn one() {}\n");
    r.stage(&["src/lib.rs".into()]).await.unwrap();
    r.commit("Add one").await.unwrap();
    write(&root, "src/lib.rs", "pub fn one() {}\npub fn two() {}\n");
    r.stage(&["src/lib.rs".into()]).await.unwrap();
    r.commit("Add two").await.unwrap();
    write(
        &root,
        "src/lib.rs",
        "pub fn one() {}\npub fn two() {}\npub fn three() {}\n",
    );
    write(&root, "NOTES.md", "notes\n");
    r.stage(&["NOTES.md".into()]).await.unwrap();
    write(&root, ".env", "SECRET=1\n");

    let app = tempfile::tempdir().unwrap();
    let state = AppState::new(app.path().join("data"), app.path().join("config")).unwrap();
    let id = state
        .db(|c| gitpilot_lib::db::add(c, &root.display().to_string(), "demo"))
        .unwrap()
        .id;
    World {
        _repo: dir,
        _app: app,
        root,
        state,
        id,
    }
}

async fn ask(w: &World, id: i64, method: &str, params: Value) -> Value {
    let line =
        json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }).to_string();
    let reply = handle_line(&w.state, &line)
        .await
        .expect("a request is answered");
    assert_eq!(reply["jsonrpc"], "2.0");
    assert_eq!(reply["id"], id);
    reply
}

/// The text of a tool's answer, and whether it was an error the agent should read.
async fn tool(w: &World, name: &str, args: Value) -> (String, bool) {
    let reply = ask(
        w,
        9,
        "tools/call",
        json!({ "name": name, "arguments": args }),
    )
    .await;
    let result = &reply["result"];
    let text = result["content"][0]["text"].as_str().unwrap().to_string();
    (text, result["isError"].as_bool().unwrap_or(false))
}

#[tokio::test]
async fn the_handshake_and_the_tool_list_are_what_a_client_expects() {
    let w = world().await;
    let init = ask(
        &w,
        1,
        "initialize",
        json!({ "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "test", "version": "0" } }),
    )
    .await;
    assert_eq!(init["result"]["protocolVersion"], "2025-06-18");
    assert!(init["result"]["capabilities"]["tools"].is_object());

    // The client's "initialized" notification gets no answer at all.
    let note = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }).to_string();
    assert!(handle_line(&w.state, &note).await.is_none());

    let list = ask(&w, 2, "tools/list", json!({})).await;
    let names: Vec<&str> = list["result"]["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect();
    assert_eq!(
        names,
        [
            "list_repositories",
            "working_changes",
            "file_diff",
            "recent_commits",
            "file_timeline",
            "file_credits"
        ]
    );

    assert_eq!(ask(&w, 3, "ping", json!({})).await["result"], json!({}));
}

#[tokio::test]
async fn protocol_mistakes_are_protocol_errors() {
    let w = world().await;
    // A 2026-revision client probes first; anything but a result sends it to `initialize`.
    let probe = ask(&w, 1, "server/discover", json!({})).await;
    assert_eq!(probe["error"]["code"], -32601);

    let unknown = ask(
        &w,
        2,
        "tools/call",
        json!({ "name": "commit_all", "arguments": {} }),
    )
    .await;
    assert_eq!(unknown["error"]["code"], -32602);

    let garbage = handle_line(&w.state, "{not json").await.unwrap();
    assert_eq!(garbage["error"]["code"], -32700);
}

#[tokio::test]
async fn an_agent_sees_the_repository_the_way_the_app_does() {
    let w = world().await;

    let (text, err) = tool(&w, "list_repositories", json!({})).await;
    assert!(!err, "{text}");
    let repos: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(repos[0]["id"], w.id);
    assert_eq!(repos[0]["name"], "demo");
    assert_eq!(repos[0]["branch"], "main");

    // By name as well as by id.
    let (text, err) = tool(&w, "working_changes", json!({ "repo": "DEMO" })).await;
    assert!(!err, "{text}");
    let st: Value = serde_json::from_str(&text).unwrap();
    let files: Vec<(&str, &str)> = st["files"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| (f["path"].as_str().unwrap(), f["area"].as_str().unwrap()))
        .collect();
    assert!(files.contains(&("src/lib.rs", "unstaged")), "{files:?}");
    assert!(files.contains(&("NOTES.md", "staged")), "{files:?}");

    let (diff, err) = tool(
        &w,
        "file_diff",
        json!({ "repo": w.id, "path": "src/lib.rs" }),
    )
    .await;
    assert!(!err, "{diff}");
    assert!(diff.contains("--- a/src/lib.rs"), "{diff}");
    assert!(diff.contains("+pub fn three() {}"), "{diff}");

    let (staged, err) = tool(
        &w,
        "file_diff",
        json!({ "repo": w.id, "path": "NOTES.md", "staged": true }),
    )
    .await;
    assert!(!err, "{staged}");
    assert!(staged.contains("+notes"), "{staged}");

    let (commits, err) = tool(&w, "recent_commits", json!({ "repo": w.id, "limit": 1 })).await;
    assert!(!err, "{commits}");
    let commits: Value = serde_json::from_str(&commits).unwrap();
    assert_eq!(commits.as_array().unwrap().len(), 1);
    assert_eq!(commits[0]["subject"], "Add two");
    assert!(commits[0]["date"].as_str().unwrap().ends_with('Z'));

    let (timeline, err) = tool(
        &w,
        "file_timeline",
        json!({ "repo": w.id, "path": "src/lib.rs" }),
    )
    .await;
    assert!(!err, "{timeline}");
    assert!(
        timeline.contains("Add one") && timeline.contains("Add two"),
        "{timeline}"
    );

    let (credits, err) = tool(
        &w,
        "file_credits",
        json!({ "repo": w.id, "path": "src/lib.rs" }),
    )
    .await;
    assert!(!err, "{credits}");
    assert!(credits.contains("Test User"), "{credits}");
}

#[tokio::test]
async fn what_it_refuses_it_tells_the_agent_rather_than_failing_the_call() {
    let w = world().await;

    let (text, err) = tool(&w, "file_diff", json!({ "repo": w.id, "path": ".env" })).await;
    assert!(err);
    assert!(text.contains("sensitive"), "{text}");

    // Every tool that takes a file path applies the same rule.
    for name in ["file_timeline", "file_credits"] {
        let (text, err) = tool(&w, name, json!({ "repo": w.id, "path": ".env" })).await;
        assert!(err, "{name}: {text}");
        assert!(text.contains("sensitive"), "{name}: {text}");
        let (text, err) = tool(&w, name, json!({ "repo": w.id, "path": "../outside" })).await;
        assert!(err, "{name}: {text}");
    }

    // A typo is said to be nowhere, not "not committed yet".
    let (text, err) = tool(
        &w,
        "file_credits",
        json!({ "repo": w.id, "path": "no/such/file.rs" }),
    )
    .await;
    assert!(!err, "{text}");
    assert!(text.contains("notFound"), "{text}");

    let (text, err) = tool(
        &w,
        "file_diff",
        json!({ "repo": w.id, "path": "../outside" }),
    )
    .await;
    assert!(err, "{text}");

    let (text, err) = tool(&w, "working_changes", json!({ "repo": 9999 })).await;
    assert!(err);
    assert!(text.contains("list_repositories"), "{text}");

    let (text, err) = tool(
        &w,
        "recent_commits",
        json!({ "repo": w.id, "branch": "--all" }),
    )
    .await;
    assert!(err, "{text}");

    // Nothing an agent asked for changed the repository.
    let g = Git::new(locate_git(None).unwrap());
    let r = Repo {
        git: &g,
        path: &w.root,
    };
    let st = r.status().await.unwrap();
    assert_eq!(st.files.len(), 3, "{:?}", st.files);
}
