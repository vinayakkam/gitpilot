//! Who wrote these lines: a person, or an agent?
//!
//! Agents sign their work, when they sign it at all, in the commit rather than in the code: a
//! `Co-Authored-By` trailer, a "Generated with" line, a bot address, an author name that is a
//! product. So this reads the commits behind a file's lines and says which of them came from one.
//!
//! It reports what is written down and nothing else. A repository whose commits carry no such
//! line -- GitPilot's own, deliberately -- reads as entirely human, and that is the honest answer
//! to the question as asked: nobody wrote it down. It is a credit check, not a detector.

use std::collections::HashMap;

use serde::Serialize;
use ts_rs::TS;

use super::repo::Repo;
use super::rewrite::{Backup, RebaseAction, RebaseStep};
use super::validate as v;
use crate::error::{AppError, AppResult};

/// What to look for, and what to call it. Matched against a lowercased haystack.
const AGENTS: &[(&str, &[&str])] = &[
    (
        "Claude Code",
        &[
            "claude code",
            "noreply@anthropic.com",
            "claude-code",
            "@anthropic.com",
        ],
    ),
    (
        "Claude",
        &[
            "co-authored-by: claude",
            "claude <",
            "claude-opus",
            "claude-sonnet",
        ],
    ),
    ("GitHub Copilot", &["copilot", "copilot-swe-agent"]),
    (
        "Cursor",
        &["cursoragent", "cursor agent", "@cursor.com", "cursor <"],
    ),
    (
        "Codex",
        &["codex <", "chatgpt", "@openai.com", "openai codex"],
    ),
    (
        "Devin",
        &["devin-ai-integration", "devin <", "@cognition.ai"],
    ),
    (
        "Gemini",
        &[
            "gemini-code-assist",
            "google-labs-jules",
            "jules <",
            "gemini <",
        ],
    ),
    ("Aider", &["aider (", "aider <", "co-authored-by: aider"]),
    ("OpenHands", &["openhands", "opendevin"]),
    ("Windsurf", &["windsurf", "codeium"]),
    ("Antigravity", &["antigravity"]),
];

/// The name of the agent behind a commit, from its author and its message. `None` means nothing
/// in the commit says an agent had a hand in it.
///
/// The author and address are read whole. The message is read only where it credits someone
/// ([`is_credit_line`]): a commit that says "install Claude Code" or "fix the Copilot parser" is
/// about the tool, not by it, and reading every word credited such commits to the product.
pub fn agent_for(author_name: &str, author_email: &str, message: &str) -> Option<&'static str> {
    let author = format!(
        "{}\n{}",
        author_name.to_lowercase(),
        author_email.to_lowercase()
    );
    if let Some(name) = named_agent(&author) {
        return Some(name);
    }
    if let Some(name) = message
        .lines()
        .filter(|l| is_credit_line(l))
        .find_map(|l| named_agent(&l.to_lowercase()))
    {
        return Some(name);
    }
    // Anything else that signs itself as a machine: "someone-bot <...>", "x[bot]".
    let author = author_name.to_lowercase();
    let email = author_email.to_lowercase();
    if author.ends_with("[bot]")
        || email.contains("[bot]")
        || email.ends_with("@bots.noreply.github.com")
    {
        return Some("A bot");
    }
    None
}

/// The first agent a lowercased text names, by [`AGENTS`]' needles.
fn named_agent(hay: &str) -> Option<&'static str> {
    AGENTS
        .iter()
        .find(|(_, needles)| needles.iter().any(|n| hay.contains(n)))
        .map(|(name, _)| *name)
}

/// One person, however many ways they have signed their commits.
///
/// The same human is `Vinayak Kamath <v@example.com>` in one commit and `vinayakkam
/// <v@example.com>` in the next, and listing them twice answers the question wrongly: it says
/// two people wrote this file. Commits are therefore grouped by **who the address belongs
/// to**, not by the name typed next to it.
///
/// The address is normalised the way the services that issue them actually work: case is
/// ignored, a `+tag` suffix is part of nobody's identity, and GitHub's
/// `1234567+octocat@users.noreply.github.com` is octocat. Git's own `.mailmap` is applied
/// before this (`%aN`/`%aE`), so anyone who needs a mapping this cannot infer -- two different
/// addresses, one person -- has the standard place to write it down.
pub fn identity_key(name: &str, email: &str) -> String {
    let email = email.trim().to_lowercase();
    if email.is_empty() {
        return format!("name:{}", name.trim().to_lowercase());
    }
    let (local, domain) = email.split_once('@').unwrap_or((email.as_str(), ""));
    let mut local = local.split('+').next().unwrap_or(local).to_string();
    // GitHub hands out `<id>+<login>@users.noreply.github.com`; the person is the login.
    if domain.ends_with("users.noreply.github.com") {
        if let Some((_, login)) = email.split('@').next().unwrap_or("").split_once('+') {
            local = login.to_string();
        }
    }
    format!("{local}@{domain}")
}

/// The better of two spellings of the same person's name: the one that looks like a name.
///
/// "Vinayak Kamath" over "vinayakkam", because a display name with a space in it is the one
/// they chose for people to read.
pub fn nicer_name(a: &str, b: &str) -> String {
    if a.is_empty() {
        return b.to_string();
    }
    if b.is_empty() {
        return a.to_string();
    }
    let score = |n: &str| {
        (
            n.contains(' ') as u8,
            n.chars().any(char::is_uppercase) as u8,
            n.len(),
        )
    };
    if score(b) > score(a) {
        b.to_string()
    } else {
        a.to_string()
    }
}

#[derive(Debug, Clone, Serialize, TS, PartialEq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct AttributionShare {
    /// The agent's name, or the person's, as the commit gives it.
    pub who: String,
    /// `true` when `who` is an agent rather than a person.
    pub agent: bool,
    pub lines: u32,
    /// Commits of theirs that are still visible in the file.
    pub commits: u32,
}

/// Why there is nothing to account for. Blame answers one question -- who last touched each
/// line of a text file that Git is tracking -- and a file can fail to be that in several
/// ordinary ways. Each of them used to come back as `fatal: ...` in a red box, which told the
/// user that GitPilot had broken rather than that the question didn't apply.
#[derive(Debug, Clone, Copy, Serialize, TS, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub enum AttributionGap {
    /// The repository has no commits yet, so nothing has been credited to anyone.
    NoCommits,
    /// Not committed yet: new, or staged but never committed.
    Untracked,
    /// Tracked, but not in the working tree any more (deleted, or not checked out).
    Missing,
    /// Nowhere: not on disk, not in the index, not in `HEAD`. Usually a typo in the path.
    NotFound,
    /// Not text. Blame works on lines, and this file has none.
    Binary,
    /// Another repository mounted here. Its commits belong to it, not to this one.
    Submodule,
    /// A file with no lines in it at all.
    Empty,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FileAttribution {
    /// Set when blame does not apply to this file; `shares` is then empty.
    pub gap: Option<AttributionGap>,
    pub total_lines: u32,
    /// Lines whose commit says an agent had a hand in it.
    pub agent_lines: u32,
    /// Biggest share first; agents and people together, each marked.
    pub shares: Vec<AttributionShare>,
    /// The file was too long to blame in full, so this covers the start of it.
    pub truncated: bool,
}

/// Splits `git log --no-walk` output of `<hash>\x1f<name>\x1f<email>\x1f<body>\x1e`.
#[derive(Debug, Clone, PartialEq)]
pub struct CommitWho {
    pub name: String,
    /// Who the address says this is; commits that share one are one person.
    pub key: String,
    pub agent: Option<&'static str>,
}

pub fn parse_commits(raw: &str) -> HashMap<String, CommitWho> {
    let mut out = HashMap::new();
    for record in raw.split('\x1e') {
        let record = record.trim_start_matches('\n');
        if record.is_empty() {
            continue;
        }
        let f: Vec<&str> = record.splitn(4, '\x1f').collect();
        let (Some(hash), Some(name), Some(email), Some(body)) =
            (f.first(), f.get(1), f.get(2), f.get(3))
        else {
            continue;
        };
        out.insert(
            (*hash).to_string(),
            CommitWho {
                name: (*name).to_string(),
                key: identity_key(name, email),
                agent: agent_for(name, email, body),
            },
        );
    }
    out
}

/// Adds up a blame into shares, biggest first.
///
/// People are grouped by their address rather than by the name beside it, so one person who
/// has committed under two spellings of their name is one line here, not two. An agent is
/// grouped by the agent's name, since that is the thing being reported.
pub fn tally(
    line_commits: &[String],
    who: &HashMap<String, CommitWho>,
) -> (Vec<AttributionShare>, u32) {
    struct Group {
        name: String,
        agent: bool,
        lines: u32,
        commits: std::collections::HashSet<String>,
    }
    let mut groups: HashMap<String, Group> = HashMap::new();
    let mut agent_lines = 0;

    for hash in line_commits {
        let (key, name, agent) = match who.get(hash) {
            Some(w) => match w.agent {
                Some(a) => (format!("agent:{a}"), a.to_string(), true),
                None => (format!("person:{}", w.key), w.name.clone(), false),
            },
            None => ("none:".to_string(), "Not committed yet".to_string(), false),
        };
        if agent {
            agent_lines += 1;
        }
        let g = groups.entry(key).or_insert_with(|| Group {
            name: name.clone(),
            agent,
            lines: 0,
            commits: std::collections::HashSet::new(),
        });
        g.lines += 1;
        g.commits.insert(hash.clone());
        if !agent {
            g.name = nicer_name(&g.name, &name);
        }
    }

    let mut shares: Vec<AttributionShare> = groups
        .into_values()
        .map(|g| AttributionShare {
            who: g.name,
            agent: g.agent,
            lines: g.lines,
            commits: g.commits.len() as u32,
        })
        .collect();
    // Agents first within the same size, so the answer to "did a machine write this?" is at the top.
    shares.sort_by(|a, b| {
        b.lines
            .cmp(&a.lines)
            .then_with(|| b.agent.cmp(&a.agent))
            .then_with(|| a.who.cmp(&b.who))
    });
    (shares, agent_lines)
}

impl Repo<'_> {
    /// Nothing to blame, and the reason why. Cheap: one index read and a look at the file.
    ///
    /// Done before blame rather than by reading blame's failure, because `fatal: no such path
    /// 'x' in HEAD` is the same message for a brand-new file and for a typo, and only one of
    /// those is worth a red box.
    async fn attribution_gap(&self, path: &str) -> AppResult<Option<AttributionGap>> {
        if self.is_unborn().await {
            return Ok(Some(AttributionGap::NoCommits));
        }
        // `<mode> <sha> <stage>	<path>` for every index entry matching the path.
        let staged = self
            .read(["ls-files", "--stage", "-z", "--", path])
            .await
            .unwrap_or_default();
        let entry = staged.split('\0').find(|s| !s.is_empty());
        let Some(entry) = entry else {
            // Not in the index: new, staged for deletion, or not there at all. Only the first
            // is "not committed yet"; a typo must not read as a brand-new file.
            if std::fs::symlink_metadata(self.path.join(path)).is_ok() {
                return Ok(Some(AttributionGap::Untracked));
            }
            let in_head = self
                .read(["cat-file", "-e", &format!("HEAD:{path}")])
                .await
                .is_ok();
            return Ok(Some(if in_head {
                AttributionGap::Missing
            } else {
                AttributionGap::NotFound
            }));
        };
        if entry.starts_with("160000") {
            return Ok(Some(AttributionGap::Submodule));
        }
        // Staged but never committed is still "not committed yet" as far as credit goes.
        let in_head = self
            .read(["cat-file", "-e", &format!("HEAD:{path}")])
            .await
            .is_ok();
        if !in_head {
            return Ok(Some(AttributionGap::Untracked));
        }

        let full = self.path.join(path);
        // A symlink is listed but not followed, so judge the link itself.
        let meta = match std::fs::symlink_metadata(&full) {
            Ok(m) => m,
            Err(_) => return Ok(Some(AttributionGap::Missing)),
        };
        if meta.is_dir() {
            return Ok(Some(AttributionGap::Submodule));
        }
        if meta.is_file() {
            if meta.len() == 0 {
                return Ok(Some(AttributionGap::Empty));
            }
            if is_binary(&full) {
                return Ok(Some(AttributionGap::Binary));
            }
        }
        Ok(None)
    }

    /// Who the commits behind one file's lines say wrote them.
    pub async fn file_attribution(&self, path: &str) -> AppResult<FileAttribution> {
        let path = v::rel_path(path)?;
        if let Some(gap) = self.attribution_gap(path).await? {
            return Ok(FileAttribution {
                gap: Some(gap),
                total_lines: 0,
                agent_lines: 0,
                shares: Vec::new(),
                truncated: false,
            });
        }
        let blame = self.blame(path, None).await?;
        let line_commits: Vec<String> = blame
            .lines
            .iter()
            .filter_map(|l| blame.commits.get(l.commit as usize))
            .map(|c| c.hash.clone())
            .collect();
        if line_commits.is_empty() {
            return Ok(FileAttribution {
                gap: Some(AttributionGap::Empty),
                total_lines: 0,
                agent_lines: 0,
                shares: Vec::new(),
                truncated: false,
            });
        }

        // One read for every commit still visible in the file: the trailers that say an agent was
        // involved are in the body, which blame's porcelain output does not carry.
        let mut unique: Vec<String> = line_commits.clone();
        unique.sort();
        unique.dedup();
        unique.retain(|h| !h.chars().all(|c| c == '0'));
        let who = if unique.is_empty() {
            HashMap::new()
        } else {
            let mut args: Vec<String> = vec![
                "log".into(),
                "--no-walk".into(),
                // %aN/%aE, not %an/%ae: git applies .mailmap, which is where anyone who needs a
                // mapping GitPilot cannot work out for itself writes it down.
                "--format=%H\x1f%aN\x1f%aE\x1f%B\x1e".into(),
            ];
            args.extend(unique);
            parse_commits(&self.read(&args).await?)
        };

        let (shares, agent_lines) = tally(&line_commits, &who);
        Ok(FileAttribution {
            gap: None,
            total_lines: line_commits.len() as u32,
            agent_lines,
            shares,
            truncated: blame.truncated,
        })
    }
}

/// Whether a file reads as binary, by the rule Git itself uses: a NUL byte near the start.
fn is_binary(full: &std::path::Path) -> bool {
    use std::io::Read;
    let Ok(mut f) = std::fs::File::open(full) else {
        return false;
    };
    let mut buf = [0u8; 8000];
    match f.read(&mut buf) {
        Ok(n) => buf[..n].contains(&0),
        Err(_) => false,
    }
}

// ---------- taking the credit lines back out ----------

/// Trailer keys that can carry a credit. `Signed-off-by` is deliberately not one of them: it is
/// a legal statement about who is responsible for the patch, not a credit, and removing it
/// would change what the commit claims.
const CREDIT_KEYS: &[&str] = &[
    "co-authored-by",
    "co-committed-by",
    "assisted-by",
    "generated-by",
    "generated-with",
    "created-by",
];

/// Phrases that make a free-standing line a credit rather than prose about the work.
const CREDIT_PHRASES: &[&str] = &[
    "generated with",
    "generated by",
    "co-authored with",
    "written with",
    "written by",
    "created with",
    "created by",
    "assisted by",
    "with help from",
];

/// Whether one line of a commit message is an agent credit.
///
/// Two shapes count, and nothing else. A trailer whose value names an agent
/// (`Co-Authored-By: Claude <noreply@anthropic.com>`), and a line that both names an agent and
/// says it made the commit (`🤖 Generated with Claude Code`). Prose that merely mentions an
/// agent -- "Fix the Copilot suggestion parser" -- is a sentence about the work and is left
/// where it is.
pub fn is_credit_line(line: &str) -> bool {
    let t = line.trim();
    if t.is_empty() {
        return false;
    }
    let lower = t.to_lowercase();
    if let Some((key, value)) = t.split_once(':') {
        let key = key.trim().to_lowercase().replace(' ', "-");
        if CREDIT_KEYS.contains(&key.as_str()) && agent_for(value, value, "").is_some() {
            return true;
        }
    }
    // A markdown link counts as naming the agent: "[Claude Code](https://claude.com/claude-code)".
    CREDIT_PHRASES.iter().any(|p| lower.contains(p)) && agent_for(t, t, "").is_some()
}

/// The message with every agent credit line taken out, or `None` when there was none to take.
///
/// Blank lines left stranded by a removal go too, so a message that ended in a trailer block
/// does not end in a paragraph break instead.
pub fn strip_credits(message: &str) -> Option<(String, Vec<String>)> {
    let mut removed = Vec::new();
    let mut kept: Vec<&str> = Vec::new();
    for line in message.lines() {
        if is_credit_line(line) {
            removed.push(line.trim().to_string());
        } else {
            kept.push(line);
        }
    }
    if removed.is_empty() {
        return None;
    }
    // Trailing blank lines, and any run of blanks a removal opened up in the middle.
    let mut out: Vec<&str> = Vec::new();
    for line in kept {
        if line.trim().is_empty() && out.last().is_some_and(|l: &&str| l.trim().is_empty()) {
            continue;
        }
        out.push(line);
    }
    while out.last().is_some_and(|l| l.trim().is_empty()) {
        out.pop();
    }
    while out.first().is_some_and(|l| l.trim().is_empty()) {
        out.remove(0);
    }
    Some((out.join("\n"), removed))
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CreditedCommit {
    pub hash: String,
    pub short_hash: String,
    pub subject: String,
    pub author: String,
    #[ts(type = "number")]
    pub time: i64,
    /// Already on a remote: rewriting it needs a second confirmation.
    pub pushed: bool,
    /// The lines that would go.
    pub removed: Vec<String>,
    /// What the message would become.
    pub new_message: String,
    /// The whole message would be empty without the credits, so this one is left alone.
    pub would_empty: bool,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct CreditSweep {
    /// Commits that carry a credit, oldest first (the order a rewrite would walk them).
    pub commits: Vec<CreditedCommit>,
    /// How many commits were looked at.
    pub scanned: u32,
    /// Any of them is a merge, which this cannot rewrite.
    pub has_merge: bool,
    /// What `base` the scan used, echoed back so the rewrite rewrites the same range.
    pub base: Option<String>,
}

impl Repo<'_> {
    /// Commits in `base..HEAD` (or the whole branch, for `None`) whose message credits an agent.
    pub async fn credit_scan(&self, base: Option<&str>) -> AppResult<CreditSweep> {
        let commits = self.rebase_commits(base).await?;
        let scanned = commits.len() as u32;
        let has_merge = commits.iter().any(|c| c.is_merge);
        let mut out = Vec::new();
        for c in &commits {
            let Some((new_message, removed)) = strip_credits(&c.message) else {
                continue;
            };
            out.push(CreditedCommit {
                hash: c.hash.clone(),
                short_hash: c.short_hash.clone(),
                subject: c.subject.clone(),
                author: c.author.clone(),
                time: c.time,
                pushed: c.pushed,
                removed,
                would_empty: new_message.trim().is_empty(),
                new_message,
            });
        }
        Ok(CreditSweep {
            commits: out,
            scanned,
            has_merge,
            base: base.map(str::to_string),
        })
    }

    /// Rewrites the messages of `hashes`, taking their agent credits out and leaving everything
    /// else -- the changes, the author, the dates, the other trailers -- exactly as it was.
    ///
    /// This is history rewriting, so it goes through the same path as editing commits by hand:
    /// a backup ref first, a clean working tree required, merges refused, and already-pushed
    /// commits only with `confirmed_pushed`.
    pub async fn credit_strip(
        &self,
        base: Option<&str>,
        hashes: &[String],
        confirmed_pushed: bool,
    ) -> AppResult<Backup> {
        if hashes.is_empty() {
            return Err(AppError::invalid("Choose at least one commit to clean."));
        }
        let wanted: std::collections::HashSet<&str> = hashes.iter().map(String::as_str).collect();
        let commits = self.rebase_commits(base).await?;
        let mut steps = Vec::new();
        let mut touched = 0;
        for c in &commits {
            if wanted.contains(c.hash.as_str()) {
                let Some((new_message, _)) = strip_credits(&c.message) else {
                    return Err(AppError::invalid(
                        "One of those commits no longer has a credit to remove. Scan again.",
                    ));
                };
                if new_message.trim().is_empty() {
                    return Err(AppError::invalid(
                        "One of those commits says nothing but the credit. Removing it would leave an empty message, so it is left as it is.",
                    ));
                }
                touched += 1;
                steps.push(RebaseStep {
                    hash: c.hash.clone(),
                    action: RebaseAction::Reword,
                    message: Some(new_message),
                });
            } else {
                steps.push(RebaseStep {
                    hash: c.hash.clone(),
                    action: RebaseAction::Pick,
                    message: None,
                });
            }
        }
        if touched != hashes.len() {
            return Err(AppError::invalid(
                "The branch changed since the scan. Scan again and try once more.",
            ));
        }
        self.rebase_interactive(base, &steps, confirmed_pushed)
            .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_agent_is_found_where_it_signed_the_commit() {
        assert_eq!(
            agent_for(
                "You",
                "you@example.com",
                "Fix it\n\nCo-Authored-By: Claude <noreply@anthropic.com>"
            ),
            Some("Claude Code")
        );
        assert_eq!(
            agent_for(
                "You",
                "you@example.com",
                "Fix it\n\n\u{1f916} Generated with Claude Code"
            ),
            Some("Claude Code")
        );
        assert_eq!(
            agent_for(
                "copilot-swe-agent[bot]",
                "x@users.noreply.github.com",
                "Fix"
            ),
            Some("GitHub Copilot")
        );
        assert_eq!(
            agent_for("Cursor Agent", "agent@cursor.com", "Fix"),
            Some("Cursor")
        );
        assert_eq!(
            agent_for("devin-ai-integration[bot]", "d@x", "Fix"),
            Some("Devin")
        );
    }

    #[test]
    fn an_unknown_machine_is_still_a_machine() {
        assert_eq!(
            agent_for("whatever[bot]", "w@example.com", "Fix"),
            Some("A bot")
        );
    }

    #[test]
    fn a_person_is_left_alone() {
        assert_eq!(
            agent_for(
                "Ada Lovelace",
                "ada@example.com",
                "Fix the parser\n\nIt was wrong."
            ),
            None
        );
        // "Claude" as part of a person's name is not a trailer and must not be read as one.
        assert_eq!(
            agent_for("Claudette Smith", "cs@example.com", "Tidy up"),
            None
        );
    }

    #[test]
    fn a_commit_about_an_agent_is_not_by_one() {
        // GitPilot's own 0.8.5 release commit: it names the tools it installs, and credits no one.
        assert_eq!(
            agent_for(
                "kashish1809",
                "k@example.com",
                "release: 0.8.5 — the coding tools set up for real\n\n\
                 - Settings → Command line and MCP is switched on: install Claude Code or\n  \
                 OpenCode, then Add GitPilot."
            ),
            None
        );
        for subject in [
            "Fix the Copilot suggestion parser",
            "feat(editors): find Antigravity",
            "Detect Windsurf and Codeium installs",
            "Paste prompts into ChatGPT",
            "Support OpenHands config",
        ] {
            assert_eq!(
                agent_for("Ada", "ada@example.com", subject),
                None,
                "{subject}"
            );
        }
        // The same words in a credit line still count.
        assert_eq!(
            agent_for(
                "Ada",
                "ada@example.com",
                "Fix the parser\n\nCo-authored-by: Copilot <copilot@github.com>"
            ),
            Some("GitHub Copilot")
        );
        assert_eq!(
            agent_for(
                "Ada",
                "ada@example.com",
                "Fix\n\nGenerated with [Claude Code](https://claude.com/claude-code)"
            ),
            Some("Claude Code")
        );
    }

    fn person(name: &str, email: &str) -> CommitWho {
        CommitWho {
            name: name.to_string(),
            key: identity_key(name, email),
            agent: None,
        }
    }

    fn by(name: &str, email: &str, agent: &'static str) -> CommitWho {
        CommitWho {
            name: name.to_string(),
            key: identity_key(name, email),
            agent: Some(agent),
        }
    }

    #[test]
    fn one_person_who_signs_two_ways_is_still_one_person() {
        // The same human, two spellings of their name, one address. Listing them separately
        // answers the question wrongly: it says two people wrote this file.
        let mut who = HashMap::new();
        who.insert("a".to_string(), person("Vinayak Kamath", "v@example.com"));
        who.insert("b".to_string(), person("vinayakkam", "V@Example.com"));
        who.insert(
            "c".to_string(),
            person("vinayakkam", "v+github@example.com"),
        );
        let lines: Vec<String> = ["a", "b", "b", "c"].iter().map(|s| s.to_string()).collect();

        let (shares, _) = tally(&lines, &who);

        assert_eq!(shares.len(), 1, "{shares:?}");
        // And they are called by the name they chose for people to read.
        assert_eq!(shares[0].who, "Vinayak Kamath");
        assert_eq!((shares[0].lines, shares[0].commits), (4, 3));
    }

    #[test]
    fn two_people_are_still_two_people() {
        let mut who = HashMap::new();
        who.insert("a".to_string(), person("Ada Lovelace", "ada@example.com"));
        who.insert("b".to_string(), person("Grace Hopper", "grace@example.com"));
        let (shares, _) = tally(&["a".to_string(), "b".to_string()], &who);
        assert_eq!(shares.len(), 2);
    }

    #[test]
    fn github_hands_out_one_address_per_person_with_a_number_on_the_front() {
        assert_eq!(
            identity_key("Octo", "1234567+octocat@users.noreply.github.com"),
            identity_key("octocat", "octocat@users.noreply.github.com")
        );
        // A different login is a different person, number or no number.
        assert_ne!(
            identity_key("A", "1+octocat@users.noreply.github.com"),
            identity_key("B", "2+hubber@users.noreply.github.com")
        );
        // No address at all: the name is all there is to go on.
        assert_eq!(identity_key("Ada", ""), identity_key("ada", "  "));
    }

    #[test]
    fn the_name_people_read_wins() {
        assert_eq!(nicer_name("vinayakkam", "Vinayak Kamath"), "Vinayak Kamath");
        assert_eq!(nicer_name("Vinayak Kamath", "vinayakkam"), "Vinayak Kamath");
        assert_eq!(nicer_name("", "ada"), "ada");
    }

    #[test]
    fn shares_add_up_and_put_the_biggest_first() {
        let mut who = HashMap::new();
        who.insert("a".to_string(), person("You", "you@example.com"));
        who.insert("b".to_string(), by("You", "you@example.com", "Claude Code"));
        let lines: Vec<String> = ["a", "a", "a", "b", "b"]
            .iter()
            .map(|s| s.to_string())
            .collect();

        let (shares, agent_lines) = tally(&lines, &who);

        assert_eq!(agent_lines, 2);
        assert_eq!(shares.len(), 2);
        assert_eq!(shares[0].who, "You");
        assert_eq!(
            (shares[0].lines, shares[0].commits, shares[0].agent),
            (3, 1, false)
        );
        assert_eq!(shares[1].who, "Claude Code");
        assert_eq!(
            (shares[1].lines, shares[1].commits, shares[1].agent),
            (2, 1, true)
        );
    }

    #[test]
    fn lines_not_committed_yet_belong_to_nobody() {
        let (shares, agent_lines) = tally(&["zzz".to_string()], &HashMap::new());
        assert_eq!(agent_lines, 0);
        assert_eq!(shares[0].who, "Not committed yet");
    }

    #[test]
    fn commit_records_are_split_on_their_own_separators() {
        let raw = "aaa\u{1f}You\u{1f}you@example.com\u{1f}Fix it\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n\u{1e}bbb\u{1f}Ada\u{1f}ada@example.com\u{1f}Tidy up\n\u{1e}";
        let map = parse_commits(raw);
        assert_eq!(map.len(), 2);
        assert_eq!(map["aaa"].agent, Some("Claude Code"));
        assert_eq!(map["bbb"].name, "Ada");
        assert_eq!(map["bbb"].agent, None);
        assert_eq!(map["bbb"].key, "ada@example.com");
    }

    #[test]
    fn a_trailer_that_credits_an_agent_is_a_credit_line() {
        assert!(is_credit_line(
            "Co-Authored-By: Claude <noreply@anthropic.com>"
        ));
        assert!(is_credit_line(
            "  co-authored-by: Cursor Agent <agent@cursor.com>"
        ));
        assert!(is_credit_line(
            "\u{1f916} Generated with [Claude Code](https://claude.com/claude-code)"
        ));
        assert!(is_credit_line("Generated with Claude Code"));
    }

    #[test]
    fn prose_about_an_agent_is_not_a_credit_line() {
        // Mentioning an agent is not crediting one, and a commit about agent code must survive.
        assert!(!is_credit_line("Fix the Copilot suggestion parser"));
        assert!(!is_credit_line(
            "Co-Authored-By: Ada Lovelace <ada@example.com>"
        ));
        // A statement of responsibility is not a credit and is never touched.
        assert!(!is_credit_line(
            "Signed-off-by: Claude <noreply@anthropic.com>"
        ));
        assert!(!is_credit_line(""));
    }

    #[test]
    fn stripping_leaves_the_message_tidy() {
        let msg = "Fix the parser\n\nIt was wrong.\n\n\u{1f916} Generated with Claude Code\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n";
        let (out, removed) = strip_credits(msg).expect("there were credits");
        assert_eq!(out, "Fix the parser\n\nIt was wrong.");
        assert_eq!(removed.len(), 2);
    }

    #[test]
    fn stripping_keeps_other_trailers_and_their_block() {
        let msg = "Fix it\n\nCo-Authored-By: Claude <noreply@anthropic.com>\nSigned-off-by: Ada <ada@example.com>\n";
        let (out, _) = strip_credits(msg).expect("there were credits");
        assert_eq!(out, "Fix it\n\nSigned-off-by: Ada <ada@example.com>");
    }

    #[test]
    fn a_message_with_nothing_to_strip_is_left_entirely_alone() {
        assert!(strip_credits("Fix the parser\n\nIt was wrong.\n").is_none());
    }
}
