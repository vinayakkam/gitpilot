//! The file explorer and the per-file timeline, against real temporary repositories.

use std::path::{Path, PathBuf};
use std::sync::Once;

use gitpilot_lib::error::ErrorKind;
use gitpilot_lib::git::attribution::AttributionGap;
use gitpilot_lib::git::locate::locate_git;
use gitpilot_lib::git::repo;
use gitpilot_lib::git::timeline::FileChangeKind;
use gitpilot_lib::git::{Git, Repo};
use tempfile::TempDir;

static ENV: Once = Once::new();

fn setup_env() {
    ENV.call_once(|| {
        let dir = std::env::temp_dir().join(format!("gitpilot-explorer-home-{}", std::process::id()));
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

#[tokio::test]
async fn the_explorer_shows_one_folder_at_a_time_with_what_git_knows_about_it() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };

    write(&root, "README.md", "# Hello\n");
    write(&root, "src/main.rs", "fn main() {}\n");
    write(&root, "src/util/helpers.rs", "pub fn h() {}\n");
    write(&root, "notes.txt", "scratch\n");
    write(&root, ".gitignore", "build/\n*.log\n");
    write(&root, "build/out.bin", "binary\n");
    write(&root, "debug.log", "noise\n");
    r.stage(&["README.md".into(), "src".into(), ".gitignore".into()])
        .await
        .unwrap();
    r.commit("first").await.unwrap();

    let top = r.list_dir(None).await.unwrap();
    let names: Vec<&str> = top.iter().map(|e| e.name.as_str()).collect();
    // Folders first, then files; Git's own storage is never listed.
    assert_eq!(
        names,
        [
            "build",
            "src",
            ".gitignore",
            "debug.log",
            "notes.txt",
            "README.md"
        ]
    );
    assert!(!names.contains(&".git"));

    let by = |n: &str| top.iter().find(|e| e.name == n).unwrap();
    assert!(by("src").dir && by("src").tracked && !by("src").ignored);
    assert!(by("README.md").tracked);
    // Never added, never ignored: the explorer has to say so rather than hide it.
    assert!(!by("notes.txt").tracked && !by("notes.txt").ignored);
    assert!(by("debug.log").ignored && !by("debug.log").tracked);
    assert!(by("build").dir && by("build").ignored);
    // A file's size is shown; a folder's is not, because counting it would walk the tree.
    assert_eq!(by("README.md").size, Some(8));
    assert_eq!(by("src").size, None);

    // "srcx" must not be mistaken for a child of "src".
    write(&root, "srcx/other.rs", "\n");
    let inside = r.list_dir(Some("src")).await.unwrap();
    let names: Vec<&str> = inside.iter().map(|e| e.name.as_str()).collect();
    assert_eq!(names, ["util", "main.rs"]);
    assert_eq!(inside[0].path, "src/util");
    assert!(inside[0].tracked);
    assert_eq!(inside[1].path, "src/main.rs");

    // A trailing slash is the same folder.
    let again = r.list_dir(Some("src/")).await.unwrap();
    assert_eq!(again, inside);

    // Folders that are gone, and paths that try to leave the repository.
    assert_eq!(
        r.list_dir(Some("nope")).await.unwrap_err().kind,
        ErrorKind::PathNotFound
    );
    assert!(r.list_dir(Some("../..")).await.is_err());
}

#[tokio::test]
async fn a_file_timeline_follows_the_file_through_its_rename() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };

    write(&root, "docs/guide.md", "one\n");
    r.stage(&["docs/guide.md".into()]).await.unwrap();
    r.commit("add the guide").await.unwrap();

    write(&root, "docs/guide.md", "one\ntwo\nthree\n");
    r.stage(&["docs/guide.md".into()]).await.unwrap();
    r.commit("grow the guide").await.unwrap();

    std::fs::rename(root.join("docs/guide.md"), root.join("docs/manual.md")).unwrap();
    r.stage(&["docs".into()]).await.unwrap();
    r.commit("rename the guide to the manual").await.unwrap();

    let t = r.file_timeline("docs/manual.md", 50).await.unwrap();
    assert!(!t.has_more);
    assert_eq!(t.changes.len(), 3, "{:?}", t.changes);

    // Newest first: the rename, the edit, then the commit that created it.
    assert_eq!(t.changes[0].kind, FileChangeKind::Renamed);
    assert_eq!(t.changes[0].path, "docs/manual.md");
    assert_eq!(t.changes[0].orig_path.as_deref(), Some("docs/guide.md"));
    assert_eq!(t.changes[0].subject, "rename the guide to the manual");

    assert_eq!(t.changes[1].kind, FileChangeKind::Modified);
    // The name it had at the time, not the name it has now.
    assert_eq!(t.changes[1].path, "docs/guide.md");
    assert_eq!(t.changes[1].added, 2);
    assert_eq!(t.changes[1].removed, 0);

    assert_eq!(t.changes[2].kind, FileChangeKind::Added);
    assert_eq!(t.changes[2].added, 1);
    assert_eq!(t.changes[2].author, "Test User");
    assert!(t.changes[2].when > 0);

    // A shorter list says there is more; asking for a longer one shows the rest.
    // (There is no offset: git's --follow ignores --skip, so "show more" lengthens.)
    let first = r.file_timeline("docs/manual.md", 1).await.unwrap();
    assert!(first.has_more);
    assert_eq!(first.changes.len(), 1);
    assert_eq!(first.changes[0].hash, t.changes[0].hash);
    let three = r.file_timeline("docs/manual.md", 3).await.unwrap();
    assert!(!three.has_more);
    assert_eq!(three.changes.len(), 3);

    // A file git has never heard of has an empty story, not an error.
    let none = r.file_timeline("docs/nothing.md", 50).await.unwrap();
    assert!(none.changes.is_empty() && !none.has_more);
}

#[tokio::test]
async fn a_binary_file_has_no_line_counts_to_show() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    std::fs::write(root.join("logo.png"), [0u8, 1, 2, 0, 255, 0]).unwrap();
    r.stage(&["logo.png".into()]).await.unwrap();
    r.commit("add a logo").await.unwrap();

    let t = r.file_timeline("logo.png", 10).await.unwrap();
    assert_eq!(t.changes.len(), 1);
    assert!(t.changes[0].binary);
    assert_eq!((t.changes[0].added, t.changes[0].removed), (0, 0));
}

#[tokio::test]
async fn attribution_reads_the_commits_rather_than_guessing_at_the_code() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };

    write(&root, "notes.md", "one\ntwo\n");
    r.stage(&["notes.md".into()]).await.unwrap();
    r.commit("Start the notes").await.unwrap();

    // A commit that says an agent helped, in the way agents actually say it.
    write(&root, "notes.md", "one\ntwo\nthree\nfour\n");
    r.stage(&["notes.md".into()]).await.unwrap();
    r.commit("Add more\n\nCo-Authored-By: Claude <noreply@anthropic.com>")
        .await
        .unwrap();

    let a = r.file_attribution("notes.md").await.unwrap();
    assert_eq!(a.total_lines, 4);
    assert_eq!(a.agent_lines, 2, "{:?}", a.shares);
    assert!(!a.truncated);

    let agent = a.shares.iter().find(|s| s.agent).expect("an agent share");
    assert_eq!(agent.who, "Claude Code");
    assert_eq!((agent.lines, agent.commits), (2, 1));

    let person = a
        .shares
        .iter()
        .find(|s| !s.agent)
        .expect("a person's share");
    assert_eq!(person.who, "Test User");
    assert_eq!(person.lines, 2);
}

#[tokio::test]
async fn a_repository_that_credits_nobody_but_people_says_so() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    write(&root, "notes.md", "one\ntwo\nthree\n");
    r.stage(&["notes.md".into()]).await.unwrap();
    r.commit("Write the notes, by hand").await.unwrap();

    let a = r.file_attribution("notes.md").await.unwrap();
    assert_eq!(a.agent_lines, 0);
    assert_eq!(a.shares.len(), 1);
    assert!(!a.shares[0].agent);
}

#[tokio::test]
async fn a_file_blame_cannot_answer_for_says_why_rather_than_failing() {
    // Every one of these used to come back as `fatal: ...` in a red box, which told the user
    // GitPilot was broken rather than that the question doesn't apply to this file.
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };

    // Before the first commit, nothing has been credited to anyone.
    write(&root, "notes.md", "one\n");
    let a = r.file_attribution("notes.md").await.unwrap();
    assert_eq!(a.gap, Some(AttributionGap::NoCommits));
    assert_eq!(a.total_lines, 0);
    assert!(a.shares.is_empty());

    write(&root, "kept.md", "one\ntwo\n");
    std::fs::write(root.join("logo.png"), [0u8, 1, 2, 0, 255, 0]).unwrap();
    write(&root, "blank.md", "");
    r.stage(&["kept.md".into(), "logo.png".into(), "blank.md".into()])
        .await
        .unwrap();
    r.commit("first").await.unwrap();

    // Never committed: new on disk, and staged but not yet committed.
    assert_eq!(
        r.file_attribution("notes.md").await.unwrap().gap,
        Some(AttributionGap::Untracked)
    );
    write(&root, "staged.md", "one\n");
    r.stage(&["staged.md".into()]).await.unwrap();
    assert_eq!(
        r.file_attribution("staged.md").await.unwrap().gap,
        Some(AttributionGap::Untracked)
    );

    // Not text: blame works on lines and this has none.
    assert_eq!(
        r.file_attribution("logo.png").await.unwrap().gap,
        Some(AttributionGap::Binary)
    );

    // No lines at all.
    assert_eq!(
        r.file_attribution("blank.md").await.unwrap().gap,
        Some(AttributionGap::Empty)
    );

    // Tracked, but not in the working tree any more.
    std::fs::remove_file(root.join("kept.md")).unwrap();
    assert_eq!(
        r.file_attribution("kept.md").await.unwrap().gap,
        Some(AttributionGap::Missing)
    );

    // A path that is nowhere -- a typo -- is not a brand-new file.
    assert_eq!(
        r.file_attribution("does/not/exist.md").await.unwrap().gap,
        Some(AttributionGap::NotFound)
    );

    // And a file that blame can answer for still has no gap at all.
    write(&root, "kept.md", "one\ntwo\n");
    let ok = r.file_attribution("kept.md").await.unwrap();
    assert_eq!(ok.gap, None);
    assert_eq!(ok.total_lines, 2);
}

#[tokio::test]
async fn the_credit_remover_takes_the_lines_out_and_leaves_the_work_alone() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };

    write(&root, "a.md", "one\n");
    r.stage(&["a.md".into()]).await.unwrap();
    r.commit("Plain commit, nobody credited").await.unwrap();

    write(&root, "a.md", "one\ntwo\n");
    r.stage(&["a.md".into()]).await.unwrap();
    r.commit("Add two\n\nWhy: it was missing.\n\nCo-Authored-By: Claude <noreply@anthropic.com>")
        .await
        .unwrap();

    write(&root, "a.md", "one\ntwo\nthree\n");
    r.stage(&["a.md".into()]).await.unwrap();
    r.commit("Add three\n\n\u{1f916} Generated with Claude Code")
        .await
        .unwrap();

    let sweep = r.credit_scan(None).await.unwrap();
    assert_eq!(sweep.scanned, 3);
    assert!(!sweep.has_merge);
    assert_eq!(sweep.commits.len(), 2, "{:?}", sweep.commits);
    assert_eq!(sweep.commits[0].subject, "Add two");
    assert_eq!(sweep.commits[0].removed.len(), 1);
    // The reason the change was made is kept; only the credit goes.
    assert_eq!(
        sweep.commits[0].new_message,
        "Add two\n\nWhy: it was missing."
    );
    assert!(!sweep.commits[0].would_empty);
    assert_eq!(sweep.commits[1].new_message, "Add three");

    let before = g.read(&root, ["rev-parse", "HEAD:a.md"]).await.unwrap();
    let hashes: Vec<String> = sweep.commits.iter().map(|c| c.hash.clone()).collect();
    let backup = r.credit_strip(None, &hashes, false).await.unwrap();
    assert!(backup.name.starts_with("refs/gitpilot/backups/") || !backup.name.is_empty());

    // The credits are gone, the messages are otherwise untouched, and the tree is identical.
    let after = r.credit_scan(None).await.unwrap();
    assert!(after.commits.is_empty(), "{:?}", after.commits);
    assert_eq!(
        g.read(&root, ["rev-parse", "HEAD:a.md"]).await.unwrap(),
        before
    );
    let log = g.read(&root, ["log", "--format=%B", "-3"]).await.unwrap();
    assert!(!log.to_lowercase().contains("co-authored-by"));
    assert!(log.contains("Why: it was missing."));
    assert!(log.contains("Plain commit, nobody credited"));

    // Scanning again finds nothing, and asking to strip nothing is refused rather than ignored.
    assert!(r.credit_strip(None, &[], false).await.is_err());
}

/// Commits as somebody else, for the identity tests: the same person spelled two ways.
async fn commit_as(g: &Git, root: &Path, name: &str, email: &str, message: &str) {
    g.run(
        root,
        [
            "-c",
            &format!("user.name={name}"),
            "-c",
            &format!("user.email={email}"),
            "commit",
            "-m",
            message,
        ],
        gitpilot_lib::git::runner::RunOpts::default(),
    )
    .await
    .unwrap();
}

#[tokio::test]
async fn one_person_who_has_committed_under_two_spellings_is_counted_once() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };

    write(&root, "notes.md", "one\n");
    r.stage(&["notes.md".into()]).await.unwrap();
    commit_as(&g, &root, "Vinayak Kamath", "someone@example.com", "first").await;

    // The same address in a different case, and with a +tag, and the GitHub noreply form.
    write(&root, "notes.md", "one\ntwo\n");
    r.stage(&["notes.md".into()]).await.unwrap();
    commit_as(
        &g,
        &root,
        "vinayakkam",
        "Someone+github@Example.com",
        "second",
    )
    .await;

    let a = r.file_attribution("notes.md").await.unwrap();
    assert_eq!(a.total_lines, 2);
    let people: Vec<&str> = a
        .shares
        .iter()
        .filter(|s| !s.agent)
        .map(|s| s.who.as_str())
        .collect();
    assert_eq!(people.len(), 1, "one person, two spellings: {:?}", a.shares);
    // The name meant for people to read is the one shown.
    assert_eq!(people[0], "Vinayak Kamath");
    assert_eq!(a.shares[0].lines, 2);
}

#[tokio::test]
async fn githubs_noreply_address_is_the_same_person_with_or_without_its_number() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };

    write(&root, "notes.md", "one\n");
    r.stage(&["notes.md".into()]).await.unwrap();
    commit_as(
        &g,
        &root,
        "ada",
        "12345+ada@users.noreply.github.com",
        "first",
    )
    .await;

    write(&root, "notes.md", "one\ntwo\n");
    r.stage(&["notes.md".into()]).await.unwrap();
    commit_as(
        &g,
        &root,
        "Ada Lovelace",
        "ada@users.noreply.github.com",
        "second",
    )
    .await;

    let a = r.file_attribution("notes.md").await.unwrap();
    let people: Vec<&str> = a
        .shares
        .iter()
        .filter(|s| !s.agent)
        .map(|s| s.who.as_str())
        .collect();
    assert_eq!(people, vec!["Ada Lovelace"], "{:?}", a.shares);
}

#[tokio::test]
async fn a_file_whose_name_has_a_space_in_it_is_read_like_any_other() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };

    write(&root, "my notes.md", "one\ntwo\n");
    write(&root, "src/a file.rs", "fn a() {}\n");
    r.stage(&["my notes.md".into(), "src".into()])
        .await
        .unwrap();
    r.commit("Files with spaces in their names").await.unwrap();

    let a = r.file_attribution("my notes.md").await.unwrap();
    assert_eq!(a.gap, None, "a tracked file is not a gap");
    assert_eq!(a.total_lines, 2);

    let t = r.file_timeline("src/a file.rs", 10).await.unwrap();
    assert_eq!(t.changes.len(), 1);
    assert_eq!(t.changes[0].path, "src/a file.rs");
}

#[tokio::test]
async fn a_file_renamed_twice_is_followed_all_the_way_back() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };

    write(&root, "one.md", "a\nb\nc\nd\n");
    r.stage(&["one.md".into()]).await.unwrap();
    r.commit("Write it").await.unwrap();

    g.run(
        &root,
        ["mv", "one.md", "two.md"],
        gitpilot_lib::git::runner::RunOpts::default(),
    )
    .await
    .unwrap();
    r.commit("Rename it once").await.unwrap();

    write(&root, "two.md", "a\nb\nc\nd\ne\n");
    r.stage(&["two.md".into()]).await.unwrap();
    r.commit("Change it in the middle").await.unwrap();

    g.run(
        &root,
        ["mv", "two.md", "three.md"],
        gitpilot_lib::git::runner::RunOpts::default(),
    )
    .await
    .unwrap();
    r.commit("Rename it again").await.unwrap();

    let t = r.file_timeline("three.md", 20).await.unwrap();
    assert_eq!(t.changes.len(), 4, "{:?}", t.changes);
    // Each row carries the name the file had at that commit, which is what its diff needs.
    let names: Vec<&str> = t.changes.iter().map(|row| row.path.as_str()).collect();
    assert_eq!(names, ["three.md", "two.md", "two.md", "one.md"]);
}

#[tokio::test]
async fn a_file_deleted_and_written_again_is_read_from_the_life_it_has_now() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };
    let opts = gitpilot_lib::git::runner::RunOpts::default;

    write(&root, "notes.md", "one\n");
    r.stage(&["notes.md".into()]).await.unwrap();
    r.commit("Write it").await.unwrap();

    g.run(&root, ["rm", "notes.md"], opts()).await.unwrap();
    r.commit("Delete it").await.unwrap();

    write(&root, "notes.md", "one\ntwo\n");
    r.stage(&["notes.md".into()]).await.unwrap();
    r.commit("Write it again").await.unwrap();

    let a = r.file_attribution("notes.md").await.unwrap();
    assert_eq!(a.gap, None);
    assert_eq!(a.total_lines, 2);

    // The timeline shows the whole life, deletion included.
    let t = r.file_timeline("notes.md", 20).await.unwrap();
    assert!(t.changes.len() >= 3, "{:?}", t.changes);
}

#[tokio::test]
async fn a_folder_with_a_name_in_another_script_is_listed_like_any_other() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };

    write(&root, "दस्तावेज़/टिप्पणी.md", "एक\n");
    r.stage(&["दस्तावेज़".into()]).await.unwrap();
    r.commit("Notes in Devanagari").await.unwrap();

    let top = r.list_dir(None).await.unwrap();
    assert!(
        top.iter().any(|e| e.name == "दस्तावेज़"),
        "{:?}",
        top.iter().map(|e| &e.name).collect::<Vec<_>>()
    );
    let inside = r.list_dir(Some("दस्तावेज़")).await.unwrap();
    assert_eq!(inside.len(), 1);
    assert_eq!(inside[0].name, "टिप्पणी.md");

    let a = r.file_attribution("दस्तावेज़/टिप्पणी.md").await.unwrap();
    assert_eq!(a.gap, None, "a tracked file in any script is not a gap");
    assert_eq!(a.total_lines, 1);
}

#[tokio::test]
async fn a_commit_whose_whole_message_is_a_credit_is_left_alone() {
    let g = git();
    let (_d, root) = new_repo(&g).await;
    let r = Repo {
        git: &g,
        path: &root,
    };

    write(&root, "a.md", "one\n");
    r.stage(&["a.md".into()]).await.unwrap();
    r.commit("Start").await.unwrap();

    write(&root, "a.md", "one\ntwo\n");
    r.stage(&["a.md".into()]).await.unwrap();
    r.commit("Co-Authored-By: Claude <noreply@anthropic.com>")
        .await
        .unwrap();

    let sweep = r.credit_scan(None).await.unwrap();
    let found = sweep
        .commits
        .iter()
        .find(|c| c.subject.contains("Claude"))
        .expect("the credit-only commit is found");
    // Found, flagged, and never emptied: a commit with no message at all is worse than one
    // with a credit in it.
    assert!(found.would_empty, "{found:?}");
}
