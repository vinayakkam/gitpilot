//! What a merge or rebase will do, before it is done: the commits that come in (or get replayed),
//! whether it is a fast-forward, which files may conflict, and uncommitted changes Git would
//! refuse to run over. Reads only.
//!
//! Conflicts are predicted with `git merge-tree --write-tree` (Git 2.38+), which merges in memory
//! without touching the working tree or the index. For a rebase that is a prediction for the end
//! result, not commit by commit, so the UI says "may conflict" rather than "will".

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::repo::Repo;
use super::runner::RunOpts;
use super::status::Area;
use super::validate as v;
use crate::error::{AppError, AppResult};

/// Commits listed in a preview; the rest are counted.
const LIST_LIMIT: usize = 50;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum IntegrateKind {
    Merge,
    Rebase,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct PreviewCommit {
    pub hash: String,
    pub short_hash: String,
    pub subject: String,
    pub author: String,
    #[ts(type = "number")]
    pub time: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct IntegratePreview {
    pub kind: IntegrateKind,
    /// The current branch.
    pub current: String,
    /// The branch being merged in, or rebased onto.
    pub other: String,
    /// Merge: the commits `other` brings in. Rebase: the current branch's own commits, which are
    /// replayed (merge commits are left out, as `git rebase` leaves them out). Newest first, at
    /// most 50; `total` counts them all.
    pub commits: Vec<PreviewCommit>,
    pub total: u32,
    /// Merge: commits the current branch has that `other` doesn't. Rebase: commits on `other`
    /// the branch will now sit on top of.
    pub other_side: u32,
    /// Nothing to do: a merge with nothing to bring in, or a rebase already on top of `other`.
    pub up_to_date: bool,
    /// A merge that only moves the branch forward, with no merge commit. False when the branch
    /// could move forward but Git is set to always make a merge commit (`merge.ff = false`).
    pub fast_forward: bool,
    /// Git is set to merge only by fast-forward (`merge.ff = only`, or `--ff-only` in the
    /// branch's `mergeOptions`), and this merge can't be one: Git will refuse it.
    pub ff_only_refused: bool,
    /// The branches share no history; Git refuses to combine them without being told to.
    pub unrelated: bool,
    /// Files the incoming side changes.
    pub files: u32,
    /// Files changed on both sides in ways Git can't combine. `None` when the check couldn't
    /// run (Git older than 2.38).
    pub conflicts: Option<Vec<String>>,
    /// Uncommitted changes Git would refuse to work over: for a merge, changed files the merge
    /// also changes, plus every staged file unless it is a fast-forward (Git won't record them
    /// in a merge commit); for a rebase, any change to a tracked file.
    pub blocked_by: Vec<String>,
}

/// `%H %h %s %an %at`, one record per commit.
const FORMAT: &str = "--format=%H%x1f%h%x1f%s%x1f%an%x1f%at%x1e";

pub fn parse_commits(raw: &str) -> Vec<PreviewCommit> {
    raw.split('\x1e')
        .filter_map(|r| {
            let r = r.trim_start_matches('\n');
            let f: Vec<&str> = r.split('\x1f').collect();
            match f.as_slice() {
                [hash, short, subject, author, time] if !hash.is_empty() => Some(PreviewCommit {
                    hash: hash.to_string(),
                    short_hash: short.to_string(),
                    subject: subject.to_string(),
                    author: author.to_string(),
                    time: time.trim().parse().unwrap_or(0),
                }),
                _ => None,
            }
        })
        .collect()
}

/// The conflicted paths from `merge-tree --write-tree --name-only -z --no-messages`: the tree
/// id, then one path per entry, NUL-separated. Each path once, sorted.
pub fn parse_merge_tree(raw: &str) -> Vec<String> {
    raw.split('\0')
        .skip(1)
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .map(str::to_string)
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect()
}

/// How `git merge` treats a merge that could be a fast-forward, from the user's config.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FfPolicy {
    /// The default: fast-forward when possible, merge commit otherwise.
    Ff,
    /// Always a merge commit (`merge.ff = false`, `--no-ff`).
    NoFf,
    /// Only fast-forwards; anything else is refused (`merge.ff = only`, `--ff-only`).
    Only,
}

/// `merge.ff`, then `branch.<name>.mergeOptions` on top, the order Git applies them in. The last
/// of `--ff`, `--no-ff` and `--ff-only` in the options wins.
fn ff_policy_from(merge_ff: &str, merge_options: &str) -> FfPolicy {
    let mut p = match merge_ff.trim().to_ascii_lowercase().as_str() {
        "false" | "no" | "off" | "0" => FfPolicy::NoFf,
        "only" => FfPolicy::Only,
        _ => FfPolicy::Ff,
    };
    for opt in merge_options.split_whitespace() {
        match opt {
            "--ff" => p = FfPolicy::Ff,
            "--no-ff" => p = FfPolicy::NoFf,
            "--ff-only" => p = FfPolicy::Only,
            _ => {}
        }
    }
    p
}

impl Repo<'_> {
    async fn ff_policy(&self, branch: &str) -> FfPolicy {
        let get = |key: String| async move {
            self.read(["config", "--get", key.as_str()])
                .await
                .unwrap_or_default()
        };
        let merge_ff = get("merge.ff".into()).await;
        let options = get(format!("branch.{branch}.mergeoptions")).await;
        ff_policy_from(&merge_ff, &options)
    }

    /// What merging `other` into the current branch, or rebasing the current branch onto it,
    /// would do.
    pub async fn integrate_preview(
        &self,
        other: &str,
        kind: IntegrateKind,
    ) -> AppResult<IntegratePreview> {
        let other = v::revision(other)?;
        let st = self.status().await?;
        if st.branch.unborn || st.branch.detached {
            return Err(AppError::invalid("Switch to a branch with commits first."));
        }
        let current = st.branch.head.clone().unwrap_or_else(|| "HEAD".into());
        self.read([
            "rev-parse",
            "--verify",
            "--end-of-options",
            &format!("{other}^{{commit}}"),
        ])
        .await
        .map_err(|_| AppError::invalid(format!("There's no branch or commit called {other}.")))?;

        let base = self
            .git
            .run(
                self.path,
                ["merge-base", "HEAD", other],
                RunOpts {
                    ok_codes: &[1],
                    read_only: true,
                    ..RunOpts::default()
                },
            )
            .await?;
        let base = base.text().trim().to_string();
        let unrelated = base.is_empty();

        let count = |range: String, no_merges: bool| async move {
            let mut args = vec!["rev-list".to_string(), "--count".into()];
            if no_merges {
                args.push("--no-merges".into());
            }
            args.push(range);
            self.read(args)
                .await
                .ok()
                .and_then(|s| s.trim().parse::<u32>().ok())
                .unwrap_or(0)
        };
        let list = |range: String, no_merges: bool| async move {
            let mut args = vec![
                "log".to_string(),
                FORMAT.into(),
                format!("--max-count={LIST_LIMIT}"),
            ];
            if no_merges {
                args.push("--no-merges".into());
            }
            args.push(range);
            args.push("--".into());
            self.read(args)
                .await
                .map(|raw| parse_commits(&raw))
                .unwrap_or_default()
        };

        let (theirs, ours) = (format!("HEAD..{other}"), format!("{other}..HEAD"));
        let (commits, total, other_side) = match kind {
            IntegrateKind::Merge => (
                list(theirs.clone(), false).await,
                count(theirs.clone(), false).await,
                count(ours.clone(), false).await,
            ),
            IntegrateKind::Rebase => (
                list(ours.clone(), true).await,
                count(ours.clone(), true).await,
                count(theirs.clone(), false).await,
            ),
        };
        let up_to_date = match kind {
            IntegrateKind::Merge => total == 0,
            IntegrateKind::Rebase => other_side == 0,
        };
        let can_fast_forward = kind == IntegrateKind::Merge && !up_to_date && other_side == 0;
        // `git merge` follows the user's merge.ff, so the preview has to as well.
        let policy = if kind == IntegrateKind::Merge {
            self.ff_policy(&current).await
        } else {
            FfPolicy::Ff
        };
        let fast_forward = can_fast_forward && policy != FfPolicy::NoFf;
        let ff_only_refused = kind == IntegrateKind::Merge
            && !up_to_date
            && !can_fast_forward
            && policy == FfPolicy::Only;

        // The files the incoming side changes: since the common base for a merge, and for a
        // rebase the ones the branch's own commits change (those are what get re-applied).
        let changed: BTreeSet<String> = if unrelated {
            BTreeSet::new()
        } else {
            let range = match kind {
                IntegrateKind::Merge => format!("{base}..{other}"),
                IntegrateKind::Rebase => format!("{base}..HEAD"),
            };
            let (a, b) = range.split_once("..").unwrap_or_default();
            self.read(["diff", "--name-only", "-z", a, b, "--"])
                .await
                .unwrap_or_default()
                .split('\0')
                .filter(|p| !p.is_empty())
                .map(str::to_string)
                .collect()
        };

        // A branch that could move forward conflicts with nothing, merge commit or not.
        let conflicts = if up_to_date || can_fast_forward || unrelated || ff_only_refused {
            Some(Vec::new())
        } else {
            self.predict_conflicts(other).await
        };

        let dirty_tracked = st
            .files
            .iter()
            .filter(|f| matches!(f.area, Area::Staged | Area::Unstaged | Area::Conflicted));
        // A rebase first checks out `other`, so an untracked file where `other` has one stops it
        // too ("untracked working tree files would be overwritten").
        let incoming: BTreeSet<String> = if kind == IntegrateKind::Rebase && !unrelated {
            self.read(["diff", "--name-only", "-z", &base, other, "--"])
                .await
                .unwrap_or_default()
                .split('\0')
                .filter(|p| !p.is_empty())
                .map(str::to_string)
                .collect()
        } else {
            BTreeSet::new()
        };
        let blocked_by: BTreeSet<String> = match kind {
            IntegrateKind::Rebase => dirty_tracked
                .map(|f| f.path.clone())
                .chain(
                    st.files
                        .iter()
                        .filter(|f| f.area == Area::Untracked && incoming.contains(&f.path))
                        .map(|f| f.path.clone()),
                )
                .collect(),
            // Files the merge changes, whatever their state; and for a merge that makes a merge
            // commit, anything staged at all: Git refuses rather than record it in that commit.
            IntegrateKind::Merge => st
                .files
                .iter()
                .filter(|f| {
                    changed.contains(&f.path)
                        || (!fast_forward && matches!(f.area, Area::Staged | Area::Conflicted))
                })
                .map(|f| f.path.clone())
                .collect(),
        };

        Ok(IntegratePreview {
            kind,
            current,
            other: other.to_string(),
            commits,
            total,
            other_side,
            up_to_date,
            fast_forward,
            ff_only_refused,
            unrelated,
            files: changed.len() as u32,
            conflicts,
            blocked_by: if up_to_date {
                Vec::new()
            } else {
                blocked_by.into_iter().collect()
            },
        })
    }

    /// Merges HEAD and `other` in memory. `None` when this Git can't (older than 2.38).
    async fn predict_conflicts(&self, other: &str) -> Option<Vec<String>> {
        let out = self
            .git
            .run(
                self.path,
                [
                    "merge-tree",
                    "--write-tree",
                    "--name-only",
                    "--no-messages",
                    "-z",
                    "HEAD",
                    other,
                ],
                RunOpts {
                    ok_codes: &[1],
                    read_only: true,
                    ..RunOpts::default()
                },
            )
            .await
            .ok()?;
        Some(if out.code == 1 {
            parse_merge_tree(&out.text())
        } else {
            Vec::new()
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ff_policy_follows_merge_ff_then_the_branch_options() {
        assert_eq!(ff_policy_from("", ""), FfPolicy::Ff);
        assert_eq!(ff_policy_from("false\n", ""), FfPolicy::NoFf);
        assert_eq!(ff_policy_from("only", ""), FfPolicy::Only);
        assert_eq!(ff_policy_from("true", "--no-ff"), FfPolicy::NoFf);
        assert_eq!(ff_policy_from("only", "--no-edit --ff"), FfPolicy::Ff);
        assert_eq!(ff_policy_from("", "--no-ff --ff-only"), FfPolicy::Only);
    }

    #[test]
    fn commit_records_are_split_on_their_separators() {
        let raw = "abc123\x1fabc\x1fAdd the thing\x1fAda\x1f1700000000\x1e\ndef456\x1fdef\x1fFix: it, again\x1fBo\x1f1700000100\x1e";
        let c = parse_commits(raw);
        assert_eq!(c.len(), 2);
        assert_eq!(c[0].subject, "Add the thing");
        assert_eq!(
            (c[1].short_hash.as_str(), c[1].time),
            ("def", 1_700_000_100)
        );
        assert!(parse_commits("").is_empty());
    }

    #[test]
    fn conflicted_paths_come_after_the_tree_once_each() {
        let raw = "0123abcd\0src/a.rs\0src/a.rs\0docs/b.md\0\0";
        assert_eq!(parse_merge_tree(raw), vec!["docs/b.md", "src/a.rs"]);
        assert!(parse_merge_tree("0123abcd\0").is_empty());
    }
}
