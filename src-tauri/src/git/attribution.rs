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
use super::validate as v;
use crate::error::AppResult;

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
pub fn agent_for(author_name: &str, author_email: &str, message: &str) -> Option<&'static str> {
    let hay = format!(
        "{}\n{}\n{}",
        author_name.to_lowercase(),
        author_email.to_lowercase(),
        message.to_lowercase()
    );
    for (name, needles) in AGENTS {
        if needles.iter().any(|n| hay.contains(n)) {
            return Some(name);
        }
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

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct FileAttribution {
    pub total_lines: u32,
    /// Lines whose commit says an agent had a hand in it.
    pub agent_lines: u32,
    /// Biggest share first; agents and people together, each marked.
    pub shares: Vec<AttributionShare>,
    /// The file was too long to blame in full, so this covers the start of it.
    pub truncated: bool,
}

/// Splits `git log --no-walk` output of `<hash>\x1f<name>\x1f<email>\x1f<body>\x1e`.
pub fn parse_commits(raw: &str) -> HashMap<String, (String, Option<&'static str>)> {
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
            ((*name).to_string(), agent_for(name, email, body)),
        );
    }
    out
}

/// Adds up a blame into shares, biggest first.
pub fn tally(
    line_commits: &[String],
    who: &HashMap<String, (String, Option<&'static str>)>,
) -> (Vec<AttributionShare>, u32) {
    let mut lines: HashMap<(String, bool), u32> = HashMap::new();
    let mut commits: HashMap<(String, bool), std::collections::HashSet<String>> = HashMap::new();
    let mut agent_lines = 0;
    for hash in line_commits {
        let (name, agent) = match who.get(hash) {
            Some((n, a)) => (
                a.map(str::to_string).unwrap_or_else(|| n.clone()),
                a.is_some(),
            ),
            None => ("Not committed yet".to_string(), false),
        };
        if agent {
            agent_lines += 1;
        }
        *lines.entry((name.clone(), agent)).or_insert(0) += 1;
        commits
            .entry((name, agent))
            .or_default()
            .insert(hash.clone());
    }
    let mut shares: Vec<AttributionShare> = lines
        .into_iter()
        .map(|((who, agent), lines)| AttributionShare {
            commits: commits
                .get(&(who.clone(), agent))
                .map(|s| s.len() as u32)
                .unwrap_or(0),
            who,
            agent,
            lines,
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
    /// Who the commits behind one file's lines say wrote them.
    pub async fn file_attribution(&self, path: &str) -> AppResult<FileAttribution> {
        let path = v::rel_path(path)?;
        let blame = self.blame(path, None).await?;
        let line_commits: Vec<String> = blame
            .lines
            .iter()
            .filter_map(|l| blame.commits.get(l.commit as usize))
            .map(|c| c.hash.clone())
            .collect();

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
                "--format=%H\x1f%an\x1f%ae\x1f%B\x1e".into(),
            ];
            args.extend(unique);
            parse_commits(&self.read(&args).await?)
        };

        let (shares, agent_lines) = tally(&line_commits, &who);
        Ok(FileAttribution {
            total_lines: line_commits.len() as u32,
            agent_lines,
            shares,
            truncated: blame.truncated,
        })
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
    fn shares_add_up_and_put_the_biggest_first() {
        let mut who = HashMap::new();
        who.insert("a".to_string(), ("You".to_string(), None));
        who.insert("b".to_string(), ("You".to_string(), Some("Claude Code")));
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
        assert_eq!(map["aaa"].1, Some("Claude Code"));
        assert_eq!(map["bbb"], ("Ada".to_string(), None));
    }
}
