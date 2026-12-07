//! The working tree as a folder tree: one directory at a time, so opening a
//! repository with a hundred thousand files costs no more than opening a small one.

use std::collections::HashSet;

use serde::Serialize;
use ts_rs::TS;

use super::repo::Repo;
use super::validate as v;
use crate::error::{AppError, AppResult, ErrorKind};

#[derive(Debug, Clone, Serialize, TS, PartialEq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct TreeEntry {
    /// The entry's own name, for display.
    pub name: String,
    /// Path relative to the repository root, forward slashes, no trailing slash.
    pub path: String,
    pub dir: bool,
    /// In Git's index (for a folder: it holds at least one file that is).
    pub tracked: bool,
    /// Excluded by .gitignore (for a folder: the whole folder is).
    pub ignored: bool,
    /// Size in bytes; `None` for folders.
    #[ts(type = "number | null")]
    pub size: Option<u64>,
    /// A symbolic link, which GitPilot shows but does not follow.
    pub link: bool,
}

/// Splits a NUL-separated `ls-files` listing.
fn lines(raw: &str) -> impl Iterator<Item = &str> {
    raw.split('\0').filter(|s| !s.is_empty())
}

/// The first path segment of `path` below `dir` ("" for the root), if it is below it.
fn child_of<'a>(dir: &str, path: &'a str) -> Option<(&'a str, bool)> {
    let rest = if dir.is_empty() {
        path
    } else {
        path.strip_prefix(dir)?.strip_prefix('/')?
    };
    let rest = rest.trim_end_matches('/');
    if rest.is_empty() {
        return None;
    }
    match rest.split_once('/') {
        Some((head, _)) => Some((head, true)),
        None => Some((rest, path.ends_with('/'))),
    }
}

/// Sorts folders before files, then by name, the way a file manager does.
fn sort(entries: &mut [TreeEntry]) {
    entries.sort_by(|a, b| {
        b.dir
            .cmp(&a.dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.name.cmp(&b.name))
    });
}

impl Repo<'_> {
    /// Lists one directory of the working tree. `rel` is `None` for the repository root.
    pub async fn list_dir(&self, rel: Option<&str>) -> AppResult<Vec<TreeEntry>> {
        let rel = match rel {
            Some(p) if !p.trim().is_empty() => Some(v::rel_path(p)?.trim_end_matches('/')),
            _ => None,
        };
        let dir = rel.unwrap_or("");
        let full = match rel {
            Some(r) => self.path.join(r),
            None => self.path.to_path_buf(),
        };
        if !full.is_dir() {
            return Err(AppError::new(
                ErrorKind::PathNotFound,
                "That folder isn't in the repository any more.",
            ));
        }

        // Two index-only git reads, scoped to this folder: what Git tracks, and what
        // .gitignore excludes. `--directory` reports a wholly ignored folder as one
        // line instead of walking into it.
        let spec: Vec<String> = match rel {
            Some(r) => vec!["--".into(), format!("{r}/")],
            None => vec![],
        };
        let mut tracked_args = vec!["ls-files".to_string(), "-z".into(), "--full-name".into()];
        tracked_args.extend(spec.iter().cloned());
        let mut ignored_args = vec![
            "ls-files".to_string(),
            "-z".into(),
            "--full-name".into(),
            "--others".into(),
            "--ignored".into(),
            "--exclude-standard".into(),
            "--directory".into(),
            "--no-empty-directory".into(),
        ];
        ignored_args.extend(spec);

        let tracked_raw = self.git.read(self.path, &tracked_args).await?;
        let ignored_raw = self.git.read(self.path, &ignored_args).await?;

        let mut tracked: HashSet<&str> = HashSet::new();
        for p in lines(&tracked_raw) {
            if let Some((name, _)) = child_of(dir, p) {
                tracked.insert(name);
            }
        }
        let mut ignored: HashSet<&str> = HashSet::new();
        for p in lines(&ignored_raw) {
            if let Some((name, _)) = child_of(dir, p) {
                ignored.insert(name);
            }
        }

        let mut out = Vec::new();
        let read = std::fs::read_dir(&full).map_err(|e| {
            AppError::new(ErrorKind::PathNotFound, "That folder couldn't be read.")
                .with_detail(e.to_string())
        })?;
        for entry in read.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            // Git's own storage is not part of the working tree.
            if rel.is_none() && name == ".git" {
                continue;
            }
            let meta = match entry.path().symlink_metadata() {
                Ok(m) => m,
                // A file that vanished between read_dir and the stat: leave it out.
                Err(_) => continue,
            };
            let link = meta.file_type().is_symlink();
            let dir_entry = meta.is_dir();
            let path = if dir.is_empty() {
                name.clone()
            } else {
                format!("{dir}/{name}")
            };
            out.push(TreeEntry {
                tracked: tracked.contains(name.as_str()),
                ignored: ignored.contains(name.as_str()),
                size: if dir_entry { None } else { Some(meta.len()) },
                name,
                path,
                dir: dir_entry,
                link,
            });
        }
        sort(&mut out);
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_is_only_a_child_of_the_folder_it_is_under() {
        assert_eq!(child_of("", "src/a.rs"), Some(("src", true)));
        assert_eq!(child_of("", "README.md"), Some(("README.md", false)));
        assert_eq!(child_of("src", "src/a.rs"), Some(("a.rs", false)));
        assert_eq!(child_of("src", "src/git/a.rs"), Some(("git", true)));
        assert_eq!(child_of("src", "docs/a.rs"), None);
        // A folder reported by --directory arrives with a trailing slash.
        assert_eq!(child_of("", "target/"), Some(("target", true)));
        assert_eq!(child_of("src", "src/"), None);
        // "srcx" must not look like a child of "src".
        assert_eq!(child_of("src", "srcx/a.rs"), None);
    }

    #[test]
    fn folders_come_before_files_and_case_does_not_reorder_names() {
        let e = |name: &str, dir: bool| TreeEntry {
            name: name.into(),
            path: name.into(),
            dir,
            tracked: true,
            ignored: false,
            size: None,
            link: false,
        };
        let mut v = vec![
            e("readme.md", false),
            e("Zebra", true),
            e("Apple.txt", false),
            e("src", true),
        ];
        sort(&mut v);
        let names: Vec<&str> = v.iter().map(|x| x.name.as_str()).collect();
        assert_eq!(names, ["src", "Zebra", "Apple.txt", "readme.md"]);
    }

    #[test]
    fn nul_separated_output_has_no_empty_entries() {
        assert_eq!(lines("a\0b\0").collect::<Vec<_>>(), ["a", "b"]);
        assert_eq!(lines("").count(), 0);
    }
}
