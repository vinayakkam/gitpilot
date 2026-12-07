//! One file's life story: every commit that touched it, what happened to it there,
//! and the name it had at the time, so renames don't break the trail.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::diff::unquote;
use super::repo::Repo;
use super::validate as v;
use crate::error::AppResult;

/// The record separator put in front of every commit, so a subject containing
/// newlines can't be mistaken for the start of the next one.
const SEP: char = '\x1e';
const FIELD: char = '\x1f';
const FORMAT: &str = "--format=\x1e%H\x1f%h\x1f%an\x1f%ae\x1f%at\x1f%s";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum FileChangeKind {
    Added,
    Modified,
    Renamed,
    Copied,
    Deleted,
    TypeChanged,
    Other,
}

impl FileChangeKind {
    fn from_status(s: &str) -> Self {
        match s.chars().next() {
            Some('A') => Self::Added,
            Some('M') => Self::Modified,
            Some('R') => Self::Renamed,
            Some('C') => Self::Copied,
            Some('D') => Self::Deleted,
            Some('T') => Self::TypeChanged,
            _ => Self::Other,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FileChange {
    pub hash: String,
    pub short: String,
    pub author: String,
    pub email: String,
    #[ts(type = "number")]
    pub when: i64,
    pub subject: String,
    /// The name the file had at this commit.
    pub path: String,
    /// The name it had before, when this commit renamed or copied it.
    pub orig_path: Option<String>,
    pub kind: FileChangeKind,
    pub added: u32,
    pub removed: u32,
    /// Git couldn't count lines, so there is no +/- to show.
    pub binary: bool,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FileTimeline {
    pub changes: Vec<FileChange>,
    pub has_more: bool,
}

/// One commit's chunk: the header fields, then the diff lines git appended.
fn chunks(raw: &str) -> impl Iterator<Item = (Vec<&str>, Vec<&str>)> {
    raw.split(SEP).filter(|c| !c.is_empty()).filter_map(|c| {
        let mut lines = c.lines();
        let header: Vec<&str> = lines.next()?.split(FIELD).collect();
        if header.len() < 6 {
            return None;
        }
        // Only the diff lines matter, and every one of them is tab-separated; a
        // subject that somehow spilled onto a second line is skipped by that test.
        let rest: Vec<&str> = lines.filter(|l| l.contains('\t')).collect();
        Some((header, rest))
    })
}

/// Parses the `--name-status` pass, which carries the kind and both names.
fn parse_names(raw: &str) -> Vec<FileChange> {
    chunks(raw)
        .filter_map(|(h, rest)| {
            let first = rest.first()?;
            let mut cols = first.split('\t');
            let status = cols.next()?;
            let a = cols.next()?;
            let b = cols.next();
            let kind = FileChangeKind::from_status(status);
            // A rename or copy names the old path first and the new one second.
            let (path, orig) = match b {
                Some(new) => (unquote(new), Some(unquote(a))),
                None => (unquote(a), None),
            };
            Some(FileChange {
                hash: h[0].to_string(),
                short: h[1].to_string(),
                author: h[2].to_string(),
                email: h[3].to_string(),
                when: h[4].parse().unwrap_or(0),
                subject: h[5].to_string(),
                path,
                orig_path: orig,
                kind,
                added: 0,
                removed: 0,
                binary: false,
            })
        })
        .collect()
}

/// Parses the `--numstat` pass: `<added>\t<removed>\t<path>`, dashes when binary.
fn parse_counts(raw: &str) -> Vec<(String, u32, u32, bool)> {
    chunks(raw)
        .filter_map(|(h, rest)| {
            let mut cols = rest.first()?.split('\t');
            let added = cols.next()?;
            let removed = cols.next()?;
            let binary = added == "-" || removed == "-";
            Some((
                h[0].to_string(),
                added.parse().unwrap_or(0),
                removed.parse().unwrap_or(0),
                binary,
            ))
        })
        .collect()
}

impl Repo<'_> {
    /// The commits that touched one file, newest first.
    ///
    /// There is no offset: `--follow` ignores `--skip`, so showing more rows means
    /// asking for a longer list rather than asking for the next page.
    pub async fn file_timeline(&self, path: &str, limit: u32) -> AppResult<FileTimeline> {
        let path = v::rel_path(path.trim().trim_end_matches(['/', '\\']))?;
        let limit = limit.clamp(1, 2000);
        // One extra row answers "is there more?" without a second count.
        let n = format!("-n{}", limit + 1);
        let args = |stat: &str| {
            vec![
                "log".to_string(),
                "--follow".into(),
                "-M".into(),
                "--no-color".into(),
                "--no-ext-diff".into(),
                FORMAT.into(),
                stat.into(),
                n.clone(),
                "HEAD".into(),
                "--".into(),
                path.to_string(),
            ]
        };
        let names = self.read(&args("--name-status")).await?;
        let counts = self.read(&args("--numstat")).await?;

        let mut changes = parse_names(&names);
        let counts = parse_counts(&counts);
        for c in changes.iter_mut() {
            if let Some((_, added, removed, binary)) = counts.iter().find(|x| x.0 == c.hash) {
                c.added = *added;
                c.removed = *removed;
                c.binary = *binary;
            }
        }
        let has_more = changes.len() as u32 > limit;
        changes.truncate(limit as usize);
        Ok(FileTimeline { changes, has_more })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HEADER: &str = "\x1eabc123\x1fabc\x1fAda\x1fada@example.com\x1f1700000000\x1fA subject";

    #[test]
    fn a_rename_keeps_both_names_and_the_new_one_is_the_path() {
        let raw = format!("{HEADER}\n\nR094\tsrc/old.rs\tsrc/new.rs\n");
        let c = parse_names(&raw);
        assert_eq!(c.len(), 1);
        assert_eq!(c[0].kind, FileChangeKind::Renamed);
        assert_eq!(c[0].path, "src/new.rs");
        assert_eq!(c[0].orig_path.as_deref(), Some("src/old.rs"));
        assert_eq!(c[0].when, 1_700_000_000);
        assert_eq!(c[0].author, "Ada");
    }

    #[test]
    fn an_ordinary_change_has_one_name_and_no_previous_one() {
        let raw = format!("{HEADER}\n\nM\tREADME.md\n");
        let c = parse_names(&raw);
        assert_eq!(c[0].kind, FileChangeKind::Modified);
        assert_eq!(c[0].path, "README.md");
        assert_eq!(c[0].orig_path, None);
    }

    #[test]
    fn a_subject_with_a_newline_does_not_start_a_new_commit() {
        let raw = format!("{HEADER}\nstill the subject\n\nM\tREADME.md\n");
        assert_eq!(parse_names(&raw).len(), 1);
    }

    #[test]
    fn quoted_paths_are_unquoted() {
        let raw = format!("{HEADER}\n\nM\t\"a\\tb.txt\"\n");
        assert_eq!(parse_names(&raw)[0].path, "a\tb.txt");
    }

    #[test]
    fn dashes_in_numstat_mean_binary_and_no_counts() {
        let raw = format!("{HEADER}\n\n-\t-\tlogo.png\n");
        let c = parse_counts(&raw);
        assert_eq!(c, vec![("abc123".to_string(), 0, 0, true)]);
        let text = format!("{HEADER}\n\n12\t3\tREADME.md\n");
        assert_eq!(
            parse_counts(&text),
            vec![("abc123".to_string(), 12, 3, false)]
        );
    }

    #[test]
    fn empty_output_is_an_empty_timeline() {
        assert!(parse_names("").is_empty());
        assert!(parse_counts("").is_empty());
    }
}
