//! The file explorer and the per-file timeline, against real temporary repositories.

use std::path::{Path, PathBuf};
use std::sync::Once;

use gitpilot_lib::error::ErrorKind;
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
