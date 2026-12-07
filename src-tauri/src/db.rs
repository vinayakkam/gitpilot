//! SQLite repository registry. Only data Git can't tell us is stored here.

use std::path::Path;

use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use ts_rs::TS;

use crate::error::{AppError, AppResult, ErrorKind};

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RepoRecord {
    #[ts(type = "number")]
    pub id: i64,
    pub path: String,
    pub name: String,
    #[ts(type = "number")]
    pub added_at: i64,
    #[ts(type = "number | null")]
    pub last_opened_at: Option<i64>,
    /// Whether the folder still exists on disk (computed, not stored).
    pub available: bool,
}

pub fn open(path: &Path) -> AppResult<Connection> {
    let conn = Connection::open(path)?;
    migrate(&conn)?;
    Ok(conn)
}

pub fn open_in_memory() -> AppResult<Connection> {
    let conn = Connection::open_in_memory()?;
    migrate(&conn)?;
    Ok(conn)
}

fn migrate(conn: &Connection) -> AppResult<()> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         CREATE TABLE IF NOT EXISTS repos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            path TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            added_at INTEGER NOT NULL,
            last_opened_at INTEGER
         );
         CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS remote_activity (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            device TEXT NOT NULL,
            device_name TEXT NOT NULL,
            command TEXT NOT NULL,
            repo TEXT,
            outcome TEXT NOT NULL,
            message TEXT NOT NULL,
            at INTEGER NOT NULL
         );
         CREATE INDEX IF NOT EXISTS remote_activity_at ON remote_activity (at DESC);
         INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', '1');",
    )?;
    Ok(())
}

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn row_to_record(r: &rusqlite::Row<'_>) -> rusqlite::Result<RepoRecord> {
    let path: String = r.get(1)?;
    Ok(RepoRecord {
        id: r.get(0)?,
        available: Path::new(&path).is_dir(),
        path,
        name: r.get(2)?,
        added_at: r.get(3)?,
        last_opened_at: r.get(4)?,
    })
}

const COLS: &str = "id, path, name, added_at, last_opened_at";

pub fn list(conn: &Connection) -> AppResult<Vec<RepoRecord>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {COLS} FROM repos ORDER BY COALESCE(last_opened_at, added_at) DESC, name COLLATE NOCASE"
    ))?;
    let rows = stmt.query_map([], row_to_record)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn get(conn: &Connection, id: i64) -> AppResult<RepoRecord> {
    conn.query_row(
        &format!("SELECT {COLS} FROM repos WHERE id = ?1"),
        [id],
        row_to_record,
    )
    .optional()?
    .ok_or_else(|| {
        AppError::new(
            ErrorKind::InvalidInput,
            "That repository is no longer registered in GitPilot.",
        )
    })
}

pub fn find_by_path(conn: &Connection, path: &str) -> AppResult<Option<RepoRecord>> {
    Ok(conn
        .query_row(
            &format!("SELECT {COLS} FROM repos WHERE path = ?1"),
            [path],
            row_to_record,
        )
        .optional()?)
}

/// Adds a repository, or returns the existing record if the path is already registered.
pub fn add(conn: &Connection, path: &str, name: &str) -> AppResult<RepoRecord> {
    if let Some(existing) = find_by_path(conn, path)? {
        return Ok(existing);
    }
    conn.execute(
        "INSERT INTO repos (path, name, added_at) VALUES (?1, ?2, ?3)",
        params![path, name, now()],
    )?;
    get(conn, conn.last_insert_rowid())
}

pub fn touch(conn: &Connection, id: i64) -> AppResult<()> {
    conn.execute(
        "UPDATE repos SET last_opened_at = ?1 WHERE id = ?2",
        params![now(), id],
    )?;
    Ok(())
}

pub fn relocate(conn: &Connection, id: i64, path: &str, name: &str) -> AppResult<RepoRecord> {
    if let Some(other) = find_by_path(conn, path)? {
        if other.id != id {
            return Err(AppError::new(
                ErrorKind::AlreadyExists,
                "That folder is already registered as another repository.",
            ));
        }
    }
    conn.execute(
        "UPDATE repos SET path = ?1, name = ?2 WHERE id = ?3",
        params![path, name, id],
    )?;
    get(conn, id)
}

pub fn rename(conn: &Connection, id: i64, name: &str) -> AppResult<RepoRecord> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::invalid("Name can't be empty."));
    }
    conn.execute(
        "UPDATE repos SET name = ?1 WHERE id = ?2",
        params![name, id],
    )?;
    get(conn, id)
}

/// Unregisters a repository. Never touches files on disk.
pub fn remove(conn: &Connection, id: i64) -> AppResult<()> {
    conn.execute("DELETE FROM repos WHERE id = ?1", [id])?;
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// What a paired device did (0.8.0).
//
// Remote control is the one part of GitPilot that acts on its own, while the user may be nowhere
// near the computer. So it keeps a record: every command a device sent, what came of it, and when.
// It lives here rather than in `settings.json` because it grows, and because the user should be
// able to read it after the fact -- this is the answer to "what did my phone do while I was out?".
//
// Only the command's name, the repository's name and the outcome sentence are kept. Never a commit
// message, never a file path, never anything from a diff: an audit trail that quietly accumulates
// the contents of someone's work would be a worse problem than the one it solves.
// ---------------------------------------------------------------------------------------------

/// How many entries to keep. Oldest are dropped as new ones arrive.
const ACTIVITY_KEPT: i64 = 500;

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct RemoteActivity {
    #[ts(type = "number")]
    pub id: i64,
    /// The device id from the envelope, so entries can be traced to one pairing.
    pub device: String,
    /// What the user called it when pairing, e.g. "Pixel".
    pub device_name: String,
    /// The command's name on the wire: "commit", "push", ...
    pub command: String,
    /// Which repository, by name. `None` for commands that aren't about one.
    pub repo: Option<String>,
    /// "ok", "failed", "refused" (not allowed, or awaiting a yes that never came) or "limited".
    pub outcome: String,
    /// The same sentence the device was shown.
    pub message: String,
    #[ts(type = "number")]
    pub at: i64,
}

const ACTIVITY_COLS: &str = "id, device, device_name, command, repo, outcome, message, at";

fn row_to_activity(r: &rusqlite::Row<'_>) -> rusqlite::Result<RemoteActivity> {
    Ok(RemoteActivity {
        id: r.get(0)?,
        device: r.get(1)?,
        device_name: r.get(2)?,
        command: r.get(3)?,
        repo: r.get(4)?,
        outcome: r.get(5)?,
        message: r.get(6)?,
        at: r.get(7)?,
    })
}

/// Records one command. Never fails the command it is recording: the caller ignores the result.
pub fn remote_activity_add(
    conn: &Connection,
    device: &str,
    device_name: &str,
    command: &str,
    repo: Option<&str>,
    outcome: &str,
    message: &str,
) -> AppResult<()> {
    conn.execute(
        "INSERT INTO remote_activity (device, device_name, command, repo, outcome, message, at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![device, device_name, command, repo, outcome, message, now()],
    )?;
    conn.execute(
        "DELETE FROM remote_activity WHERE id <= (
            SELECT MAX(id) - ?1 FROM remote_activity
         )",
        [ACTIVITY_KEPT],
    )?;
    Ok(())
}

/// Newest first, which is the order Settings shows them in.
pub fn remote_activity_list(conn: &Connection, limit: u32) -> AppResult<Vec<RemoteActivity>> {
    let mut stmt = conn.prepare(&format!(
        "SELECT {ACTIVITY_COLS} FROM remote_activity ORDER BY at DESC, id DESC LIMIT ?1"
    ))?;
    let rows = stmt.query_map([limit.clamp(1, ACTIVITY_KEPT as u32)], row_to_activity)?;
    Ok(rows.collect::<Result<_, _>>()?)
}

pub fn remote_activity_clear(conn: &Connection) -> AppResult<()> {
    conn.execute("DELETE FROM remote_activity", [])?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crud() {
        let c = open_in_memory().unwrap();
        let a = add(&c, "/tmp/a", "a").unwrap();
        let again = add(&c, "/tmp/a", "other").unwrap();
        assert_eq!(a.id, again.id);
        add(&c, "/tmp/b", "b").unwrap();
        touch(&c, a.id).unwrap();
        let l = list(&c).unwrap();
        assert_eq!(l.len(), 2);
        assert_eq!(l[0].name, "a");
        let moved = relocate(&c, a.id, "/tmp/c", "c").unwrap();
        assert_eq!(moved.path, "/tmp/c");
        remove(&c, a.id).unwrap();
        assert_eq!(list(&c).unwrap().len(), 1);
        assert!(get(&c, a.id).is_err());
    }

    #[test]
    fn the_activity_log_keeps_the_newest_entries_and_nothing_from_a_diff() {
        let conn = open_in_memory().unwrap();

        remote_activity_add(
            &conn,
            "d1",
            "Pixel",
            "commit",
            Some("gitpilot"),
            "ok",
            "Committed 1a2b3c4",
        )
        .unwrap();
        remote_activity_add(
            &conn,
            "d1",
            "Pixel",
            "push",
            Some("gitpilot"),
            "refused",
            "Not allowed yet",
        )
        .unwrap();

        let rows = remote_activity_list(&conn, 10).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].command, "push");
        assert_eq!(rows[0].outcome, "refused");
        assert_eq!(rows[1].device_name, "Pixel");
        assert_eq!(rows[1].repo.as_deref(), Some("gitpilot"));
    }

    #[test]
    fn the_activity_log_does_not_grow_for_ever() {
        let conn = open_in_memory().unwrap();
        for i in 0..ACTIVITY_KEPT + 20 {
            remote_activity_add(&conn, "d1", "Pixel", "list", None, "ok", &format!("{i}")).unwrap();
        }

        let kept: i64 = conn
            .query_row("SELECT COUNT(*) FROM remote_activity", [], |r| r.get(0))
            .unwrap();
        assert!(kept <= ACTIVITY_KEPT, "kept {kept}");
        // And it is the recent ones that survived.
        let rows = remote_activity_list(&conn, 1).unwrap();
        assert_eq!(rows[0].message, (ACTIVITY_KEPT + 19).to_string());
    }

    #[test]
    fn the_user_can_clear_the_activity_log() {
        let conn = open_in_memory().unwrap();
        remote_activity_add(&conn, "d1", "Pixel", "list", None, "ok", "1 repository").unwrap();

        remote_activity_clear(&conn).unwrap();

        assert!(remote_activity_list(&conn, 10).unwrap().is_empty());
    }
}
