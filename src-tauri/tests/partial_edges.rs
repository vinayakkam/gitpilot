//! Partial staging, unstaging and discarding at the edges: files without a final newline, and
//! hunks that changed after they were shown.

use std::path::{Path, PathBuf};
use std::sync::Once;

use gitpilot_lib::git::locate::locate_git;
use gitpilot_lib::git::repo;
use gitpilot_lib::git::status::Area;
use gitpilot_lib::git::{Git, Repo};

static ENV: Once = Once::new();

fn git() -> Git {
    ENV.call_once(|| {
        let dir = std::env::temp_dir().join(format!("gitpilot-partial-home-{}", std::process::id()));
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

async fn new_repo(g: &Git) -> (tempfile::TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    repo::init(g, dir.path(), Some("main")).await.unwrap();
    let root = repo::discover(g, dir.path()).await.unwrap();
    (dir, root)
}

fn write(root: &Path, content: &[u8]) {
    std::fs::write(root.join("f.txt"), content).unwrap();
}

async fn index(r: &Repo<'_>) -> String {
    r.git.read(r.path, ["show", ":f.txt"]).await.unwrap()
}

/// Commits `old`, writes `new`, and returns the indices of the lines `pick` chooses in the one
/// hunk of `area`'s diff, with that hunk's header and fingerprint.
async fn setup(
    r: &Repo<'_>,
    old: &[u8],
    new: &[u8],
    area: Area,
    pick: impl Fn(&str, &str) -> bool,
) -> (String, String, Vec<u32>) {
    write(r.path, old);
    r.stage(&["f.txt".into()]).await.unwrap();
    r.commit("base").await.unwrap();
    write(r.path, new);
    if area == Area::Staged {
        r.stage(&["f.txt".into()]).await.unwrap();
    }
    let d = r.file_diff("f.txt", area, None).await.unwrap();
    assert_eq!(d.hunks.len(), 1);
    let h = &d.hunks[0];
    assert!(!h.fingerprint.is_empty());
    let idx = h
        .lines
        .iter()
        .enumerate()
        .filter(|(_, l)| pick(&format!("{:?}", l.kind), &l.content))
        .map(|(i, _)| i as u32)
        .collect();
    (h.header.clone(), h.fingerprint.clone(), idx)
}

async fn stage_picked(old: &[u8], new: &[u8], pick: impl Fn(&str, &str) -> bool) -> String {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    let (h, fp, idx) = setup(&r, old, new, Area::Unstaged, pick).await;
    r.apply_lines_checked("f.txt", &h, Some(&fp), &idx, false)
        .await
        .unwrap();
    index(&r).await
}

#[tokio::test]
async fn staging_lines_after_a_last_line_without_newline_never_joins_lines() {
    // "x\na" (no final newline) grows to "x\na\nb\nc". Git used to stage "x\nab\n".
    let only_b = stage_picked(b"x\na", b"x\na\nb\nc", |k, c| k == "Add" && c == "b").await;
    assert_eq!(only_b, "x\na\nb\n");
    let only_c = stage_picked(b"x\na", b"x\na\nb\nc", |k, c| k == "Add" && c == "c").await;
    assert_eq!(only_c, "x\na\nc");
    // Only the new line of an "add the final newline" change: the old line stays, the new one is
    // added after it (never "aa").
    let nl = stage_picked(b"x\na", b"x\na\n", |k, _| k == "Add").await;
    assert_eq!(nl, "x\na\na\n");
}

#[tokio::test]
async fn ordinary_line_staging_still_works() {
    let pair = stage_picked(b"1\na\nb\n2\n", b"1\nA\nB\n2\n", |k, c| {
        k == "Add" && c == "B"
    })
    .await;
    assert_eq!(pair, "1\na\nb\nB\n2\n");
    let crlf = stage_picked(b"a\r\nb\r\n", b"a\r\nN\r\nb\r\nM\r\n", |k, c| {
        k == "Add" && c == "M"
    })
    .await;
    assert_eq!(crlf, "a\r\nb\r\nM\r\n");
}

#[tokio::test]
async fn unstaging_and_discarding_a_restored_last_line_never_joins_lines() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    // Everything staged; unstage only the removal of the old last line "a" (no newline).
    let (h, fp, idx) = setup(&r, b"x\na", b"x\na\nb\nc", Area::Staged, |k, _| k == "Del").await;
    r.apply_lines_checked("f.txt", &h, Some(&fp), &idx, true)
        .await
        .unwrap();
    assert_eq!(index(&r).await, "x\na\na\nb\nc");

    // The same lines discarded from the working copy: the file used to become "x\naa\nb\nc".
    r.unstage(&["f.txt".into()]).await.unwrap();
    write(&root, b"x\na\nb\nc");
    let d = r.file_diff("f.txt", Area::Unstaged, None).await.unwrap();
    let hk = &d.hunks[0];
    let del: Vec<u32> = hk
        .lines
        .iter()
        .enumerate()
        .filter(|(_, l)| format!("{:?}", l.kind) == "Del")
        .map(|(i, _)| i as u32)
        .collect();
    let backups = tempfile::tempdir().unwrap();
    r.discard_partial_checked(
        "f.txt",
        &hk.header,
        Some(&hk.fingerprint),
        Some(&del),
        backups.path(),
    )
    .await
    .unwrap();
    assert_eq!(
        std::fs::read_to_string(root.join("f.txt")).unwrap(),
        "x\na\na\nb\nc"
    );
}

#[tokio::test]
async fn a_hunk_rewritten_after_it_was_shown_is_refused_even_with_the_same_header() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    let (h, fp, idx) = setup(
        &r,
        b"1\n2\n3\n",
        b"1\nwhat you saw\n3\n",
        Area::Unstaged,
        |k, _| k == "Add",
    )
    .await;
    // An editor or an agent rewrites the same line before the click lands.
    write(&root, b"1\nsomething you never saw\n3\n");
    let now = r.file_diff("f.txt", Area::Unstaged, None).await.unwrap();
    assert_eq!(now.hunks[0].header, h, "the header alone can't tell");

    for e in [
        r.apply_lines_checked("f.txt", &h, Some(&fp), &idx, false)
            .await
            .unwrap_err(),
        r.apply_hunk_checked("f.txt", &h, Some(&fp), false)
            .await
            .unwrap_err(),
        r.discard_partial_checked(
            "f.txt",
            &h,
            Some(&fp),
            None,
            tempfile::tempdir().unwrap().path(),
        )
        .await
        .unwrap_err(),
    ] {
        assert!(
            e.message.contains("modified since it was displayed"),
            "{}",
            e.message
        );
    }
    assert_eq!(index(&r).await, "1\n2\n3\n", "nothing was staged");
    assert_eq!(
        std::fs::read_to_string(root.join("f.txt")).unwrap(),
        "1\nsomething you never saw\n3\n",
        "nothing was discarded"
    );

    // Shown again, it goes through.
    r.apply_hunk_checked(
        "f.txt",
        &now.hunks[0].header,
        Some(&now.hunks[0].fingerprint),
        false,
    )
    .await
    .unwrap();
    assert_eq!(index(&r).await, "1\nsomething you never saw\n3\n");
}
