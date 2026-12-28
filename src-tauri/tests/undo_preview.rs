//! Previewing a merge or rebase, and undoing the last operation, against real temporary
//! repositories.

use std::path::{Path, PathBuf};
use std::sync::Once;

use gitpilot_lib::error::ErrorKind;
use gitpilot_lib::git::locate::locate_git;
use gitpilot_lib::git::preview::IntegrateKind;
use gitpilot_lib::git::repo;
use gitpilot_lib::git::rewrite::ResetMode;
use gitpilot_lib::git::undo::{UndoMode, UndoOp};
use gitpilot_lib::git::{Git, Repo};
use tempfile::TempDir;

static ENV: Once = Once::new();

fn setup_env() {
    ENV.call_once(|| {
        let dir = std::env::temp_dir().join(format!("gitpilot-undo-home-{}", std::process::id()));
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

async fn new_repo(g: &Git) -> (TempDir, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    repo::init(g, dir.path(), Some("main")).await.unwrap();
    let root = repo::discover(g, dir.path()).await.unwrap();
    (dir, root)
}

fn write(root: &Path, rel: &str, content: &str) {
    let p = root.join(rel);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, content).unwrap();
}

fn read(root: &Path, rel: &str) -> String {
    std::fs::read_to_string(root.join(rel)).unwrap()
}

async fn commit(r: &Repo<'_>, rel: &str, content: &str, msg: &str) {
    write(r.path, rel, content);
    r.stage(&[rel.to_string()]).await.unwrap();
    r.commit(msg).await.unwrap();
}

async fn head(r: &Repo<'_>) -> String {
    r.git
        .read(r.path, ["rev-parse", "HEAD"])
        .await
        .unwrap()
        .trim()
        .to_string()
}

/// main: "base". feature (from base): two commits changing a.txt.
async fn two_branches(r: &Repo<'_>) {
    commit(r, "a.txt", "one\ntwo\nthree\n", "base").await;
    commit(r, "b.txt", "untouched\n", "add b").await;
    r.branch_create("feature", None, true).await.unwrap();
    commit(r, "a.txt", "one\nTWO\nthree\n", "feature: two").await;
    commit(r, "a.txt", "one\nTWO\nTHREE\n", "feature: three").await;
    r.branch_switch("main").await.unwrap();
}

#[tokio::test]
async fn a_merge_that_only_moves_forward_says_so_and_names_what_comes_in() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;

    let p = r
        .integrate_preview("feature", IntegrateKind::Merge)
        .await
        .unwrap();
    assert_eq!(p.current, "main");
    assert!(p.fast_forward && !p.up_to_date && !p.unrelated);
    assert_eq!((p.total, p.other_side, p.files), (2, 0, 1));
    assert_eq!(p.commits[0].subject, "feature: three", "newest first");
    assert_eq!(p.conflicts, Some(vec![]));
    assert!(p.blocked_by.is_empty());

    // The other way round there is nothing to bring in.
    r.branch_switch("feature").await.unwrap();
    let back = r
        .integrate_preview("main", IntegrateKind::Merge)
        .await
        .unwrap();
    assert!(back.up_to_date);
}

#[tokio::test]
async fn files_changed_on_both_sides_are_named_before_anything_is_touched() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    commit(&r, "a.txt", "one\nzwei\nthree\n", "main: two").await;
    let before = head(&r).await;

    let merge = r
        .integrate_preview("feature", IntegrateKind::Merge)
        .await
        .unwrap();
    assert!(!merge.fast_forward);
    assert_eq!((merge.total, merge.other_side), (2, 1));
    assert_eq!(merge.conflicts, Some(vec!["a.txt".to_string()]));

    // A rebase of main onto feature replays main's own commit on top of feature's two.
    let rebase = r
        .integrate_preview("feature", IntegrateKind::Rebase)
        .await
        .unwrap();
    assert_eq!((rebase.total, rebase.other_side), (1, 2));
    assert_eq!(rebase.commits[0].subject, "main: two");
    assert_eq!(rebase.conflicts, Some(vec!["a.txt".to_string()]));

    // Previewing changed nothing: same commit, clean tree, no merge in progress.
    assert_eq!(head(&r).await, before);
    let st = r.status().await.unwrap();
    assert!(st.files.is_empty(), "{:?}", st.files);
}

#[tokio::test]
async fn uncommitted_changes_git_would_refuse_to_work_over_are_listed() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    write(&root, "a.txt", "one\nmine\nthree\n");

    let merge = r
        .integrate_preview("feature", IntegrateKind::Merge)
        .await
        .unwrap();
    assert_eq!(merge.blocked_by, vec!["a.txt"]);

    // A change to a file the merge doesn't touch doesn't stop a merge, but any change stops a rebase.
    write(&root, "a.txt", "one\ntwo\nthree\n");
    write(&root, "b.txt", "edited\n");
    let merge = r
        .integrate_preview("feature", IntegrateKind::Merge)
        .await
        .unwrap();
    assert!(merge.blocked_by.is_empty(), "{:?}", merge.blocked_by);
    let rebase = r
        .integrate_preview("feature", IntegrateKind::Rebase)
        .await
        .unwrap();
    assert_eq!(rebase.blocked_by, vec!["b.txt"]);
}

#[tokio::test]
async fn an_unknown_branch_is_refused_in_plain_words() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    let e = r
        .integrate_preview("nope", IntegrateKind::Merge)
        .await
        .unwrap_err();
    assert!(e.message.contains("nope"), "{}", e.message);
    assert!(r
        .integrate_preview("--all", IntegrateKind::Merge)
        .await
        .is_err());
}

#[tokio::test]
async fn a_merge_can_be_undone_and_uncommitted_work_elsewhere_survives() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    let before = head(&r).await;

    let mark = r
        .undo_mark(UndoOp::Merge, "the merge of feature")
        .await
        .unwrap();
    r.merge("feature").await.unwrap();
    let point = r
        .undo_finish(mark, UndoMode::Keep)
        .await
        .expect("the branch moved");
    assert_eq!(point.before, before);
    assert_eq!(point.commits, 2);
    assert_eq!(point.branch, "main");
    assert_eq!(point.op, UndoOp::Merge);
    assert_eq!(read(&root, "a.txt"), "one\nTWO\nTHREE\n");

    // Work started after the merge, in a file the merge didn't touch, is kept.
    write(&root, "b.txt", "started after\n");
    let saved = r
        .undo(&point.backup, &point.branch, &point.after, point.mode)
        .await
        .unwrap();
    assert_eq!(head(&r).await, before);
    assert_eq!(read(&root, "a.txt"), "one\ntwo\nthree\n");
    assert_eq!(read(&root, "b.txt"), "started after\n");

    // Where the branch was is in Recover, so the undo can be undone too.
    let backups = r.backups().await.unwrap();
    let undo_backup = backups.iter().find(|b| b.name == saved.name).unwrap();
    assert_eq!(undo_backup.hash, point.after);
    assert!(
        undo_backup.label.contains("before undo"),
        "{}",
        undo_backup.label
    );
}

#[tokio::test]
async fn a_merge_commit_is_not_counted_among_the_commits_it_brought_in() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    commit(&r, "c.txt", "main's own\n", "main: c").await;

    let mark = r
        .undo_mark(UndoOp::Merge, "the merge of feature")
        .await
        .unwrap();
    r.merge("feature").await.unwrap();
    let point = r.undo_finish(mark, UndoMode::Keep).await.unwrap();
    assert_eq!(point.commits, 2, "feature's two, not the merge commit too");
}

#[tokio::test]
async fn nothing_to_undo_leaves_nothing_behind() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    r.branch_switch("feature").await.unwrap();
    let count = r.backups().await.unwrap().len();

    let mark = r
        .undo_mark(UndoOp::Merge, "the merge of main")
        .await
        .unwrap();
    r.merge("main").await.unwrap(); // already up to date
    assert!(r.undo_finish(mark, UndoMode::Keep).await.is_none());
    assert_eq!(
        r.backups().await.unwrap().len(),
        count,
        "the unused backup is gone"
    );
}

#[tokio::test]
async fn an_undo_refuses_once_the_branch_has_moved_on() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;

    let mark = r
        .undo_mark(UndoOp::Merge, "the merge of feature")
        .await
        .unwrap();
    r.merge("feature").await.unwrap();
    let point = r.undo_finish(mark, UndoMode::Keep).await.unwrap();
    commit(&r, "c.txt", "later\n", "a commit after the merge").await;
    let after_commit = head(&r).await;

    let e = r
        .undo(&point.backup, &point.branch, &point.after, point.mode)
        .await
        .unwrap_err();
    assert!(e.message.contains("moved since"), "{}", e.message);
    assert_eq!(head(&r).await, after_commit, "nothing was touched");
}

#[tokio::test]
async fn an_undo_that_would_overwrite_a_changed_file_stops_and_says_why() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;

    let mark = r
        .undo_mark(UndoOp::Merge, "the merge of feature")
        .await
        .unwrap();
    r.merge("feature").await.unwrap();
    let point = r.undo_finish(mark, UndoMode::Keep).await.unwrap();
    write(&root, "a.txt", "edited after the merge\n");

    let e = r
        .undo(&point.backup, &point.branch, &point.after, point.mode)
        .await
        .unwrap_err();
    assert_eq!(e.kind, ErrorKind::LocalChangesWouldBeOverwritten);
    assert_eq!(read(&root, "a.txt"), "edited after the merge\n");
    assert_eq!(head(&r).await, point.after);
}

#[tokio::test]
async fn a_rebase_can_be_undone() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    commit(&r, "c.txt", "main's own\n", "main: c").await;
    let before = head(&r).await;

    let mark = r
        .undo_mark(UndoOp::Rebase, "the rebase onto feature")
        .await
        .unwrap();
    r.rebase("feature").await.unwrap();
    let point = r.undo_finish(mark, UndoMode::Keep).await.unwrap();
    assert_ne!(head(&r).await, before);

    r.undo(&point.backup, &point.branch, &point.after, point.mode)
        .await
        .unwrap();
    assert_eq!(head(&r).await, before);
    assert_eq!(read(&root, "a.txt"), "one\ntwo\nthree\n");
}

#[tokio::test]
async fn a_hard_reset_is_undone_with_the_uncommitted_work_it_threw_away() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    let before = head(&r).await;
    write(&root, "a.txt", "unsaved work\n");

    let point = r
        .reset_undoable("HEAD~1", ResetMode::Hard)
        .await
        .unwrap()
        .expect("undoable");
    assert_eq!(point.mode, UndoMode::Keep);
    assert!(!root.join("b.txt").exists());

    r.undo(&point.backup, &point.branch, &point.after, point.mode)
        .await
        .unwrap();
    assert_eq!(head(&r).await, before);
    assert_eq!(read(&root, "b.txt"), "untouched\n");
    assert_eq!(read(&root, "a.txt"), "unsaved work\n");
}

#[tokio::test]
async fn a_hard_reset_to_where_you_are_still_brings_back_what_it_discarded() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    write(&root, "a.txt", "unsaved work\n");

    let point = r
        .reset_undoable("HEAD", ResetMode::Hard)
        .await
        .unwrap()
        .expect("the discarded work is worth an undo");
    assert_eq!(read(&root, "a.txt"), "one\ntwo\nthree\n");
    r.undo(&point.backup, &point.branch, &point.after, point.mode)
        .await
        .unwrap();
    assert_eq!(read(&root, "a.txt"), "unsaved work\n");
}

#[tokio::test]
async fn soft_and_mixed_resets_are_undone_without_touching_the_files() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    let before = head(&r).await;

    for mode in [ResetMode::Soft, ResetMode::Mixed] {
        let point = r.reset_undoable("HEAD~1", mode).await.unwrap().unwrap();
        assert_eq!(
            read(&root, "b.txt"),
            "untouched\n",
            "{mode:?} kept the file"
        );
        r.undo(&point.backup, &point.branch, &point.after, point.mode)
            .await
            .unwrap();
        assert_eq!(head(&r).await, before, "{mode:?}");
        let st = r.status().await.unwrap();
        assert!(st.files.is_empty(), "{mode:?}: {:?}", st.files);
    }
}

#[tokio::test]
async fn anything_staged_stops_a_merge_that_makes_a_merge_commit_but_not_a_fast_forward() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    // b.txt is a file the merge doesn't touch.
    write(&root, "b.txt", "staged, unrelated\n");
    r.stage(&["b.txt".to_string()]).await.unwrap();

    let ff = r
        .integrate_preview("feature", IntegrateKind::Merge)
        .await
        .unwrap();
    assert!(ff.fast_forward);
    assert!(ff.blocked_by.is_empty(), "{:?}", ff.blocked_by);

    // Once main has a commit of its own, the merge needs a merge commit, and Git refuses.
    r.git.read(r.path, ["stash", "push", "-q"]).await.unwrap();
    commit(&r, "c.txt", "main's own\n", "main: c").await;
    r.git.read(r.path, ["stash", "pop", "-q"]).await.unwrap();
    r.stage(&["b.txt".to_string()]).await.unwrap();
    let p = r
        .integrate_preview("feature", IntegrateKind::Merge)
        .await
        .unwrap();
    assert!(!p.fast_forward);
    assert_eq!(p.blocked_by, vec!["b.txt"]);
    assert!(r.merge("feature").await.is_err(), "and Git does refuse it");
}

#[tokio::test]
async fn an_undo_never_moves_a_different_branch_that_sits_on_the_same_commit() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    let mark = r
        .undo_mark(UndoOp::Merge, "the merge of feature")
        .await
        .unwrap();
    r.merge("feature").await.unwrap();
    let point = r.undo_finish(mark, UndoMode::Keep).await.unwrap();

    r.branch_create("copy", None, true).await.unwrap();
    let e = r
        .undo(&point.backup, &point.branch, &point.after, point.mode)
        .await
        .unwrap_err();
    assert!(
        e.message.contains("You're on copy now, not main"),
        "{}",
        e.message
    );
    assert_eq!(head(&r).await, point.after, "copy wasn't moved");

    // With no branch checked out, it says so instead of calling HEAD a branch.
    r.git
        .read(r.path, ["switch", "-q", "--detach", "main"])
        .await
        .unwrap();
    let e = r
        .undo(&point.backup, &point.branch, &point.after, point.mode)
        .await
        .unwrap_err();
    assert!(
        e.message.starts_with("You're not on a branch now"),
        "{}",
        e.message
    );

    // Back on main, the same undo works.
    r.branch_switch("main").await.unwrap();
    r.undo(&point.backup, &point.branch, &point.after, point.mode)
        .await
        .unwrap();
    assert_eq!(head(&r).await, point.before);
}

#[tokio::test]
async fn merge_ff_false_makes_a_merge_commit_so_anything_staged_blocks_it() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    r.git
        .read(r.path, ["config", "merge.ff", "false"])
        .await
        .unwrap();
    write(&root, "b.txt", "staged, unrelated\n");
    r.stage(&["b.txt".to_string()]).await.unwrap();

    let p = r
        .integrate_preview("feature", IntegrateKind::Merge)
        .await
        .unwrap();
    assert!(
        !p.fast_forward,
        "merge.ff=false always makes a merge commit"
    );
    assert!(!p.ff_only_refused);
    assert_eq!(p.blocked_by, vec!["b.txt"]);
    assert!(r.merge("feature").await.is_err(), "and Git does refuse it");
}

#[tokio::test]
async fn merge_ff_only_refuses_branches_that_have_diverged() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    r.git
        .read(r.path, ["config", "merge.ff", "only"])
        .await
        .unwrap();
    let ff = r
        .integrate_preview("feature", IntegrateKind::Merge)
        .await
        .unwrap();
    assert!(ff.fast_forward && !ff.ff_only_refused, "{ff:?}");

    commit(&r, "c.txt", "main's own\n", "main: c").await;
    let p = r
        .integrate_preview("feature", IntegrateKind::Merge)
        .await
        .unwrap();
    assert!(p.ff_only_refused, "{p:?}");
    assert!(r.merge("feature").await.is_err(), "and Git does refuse it");

    // The branch's own mergeOptions win over merge.ff.
    r.git
        .read(r.path, ["config", "branch.main.mergeOptions", "--ff"])
        .await
        .unwrap();
    let p = r
        .integrate_preview("feature", IntegrateKind::Merge)
        .await
        .unwrap();
    assert!(!p.ff_only_refused, "{p:?}");
}

#[tokio::test]
async fn an_untracked_file_the_other_branch_adds_blocks_a_rebase() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    two_branches(&r).await;
    // feature gets new.txt; main has its own commit and an untracked new.txt.
    r.branch_switch("feature").await.unwrap();
    commit(&r, "new.txt", "from feature\n", "feature: new").await;
    r.branch_switch("main").await.unwrap();
    commit(&r, "c.txt", "main's own\n", "main: c").await;
    write(&root, "new.txt", "mine, untracked\n");

    let p = r
        .integrate_preview("feature", IntegrateKind::Rebase)
        .await
        .unwrap();
    assert_eq!(p.blocked_by, vec!["new.txt"]);
    assert!(r.rebase("feature").await.is_err(), "and Git does refuse it");
    assert_eq!(read(&root, "new.txt"), "mine, untracked\n");
}
