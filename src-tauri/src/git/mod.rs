//! Git integration layer. All git processes are spawned by `runner`.

pub mod assist;
pub mod attribution;
pub mod diff;
pub mod eol;
pub mod errors;
pub mod everyday;
pub mod explore;
pub mod lfs;
pub mod locate;
pub mod log;
pub mod preview;
pub mod pulls;
pub mod redact;
pub mod reflog;
pub mod refs;
pub mod repo;
pub mod rewrite;
pub mod runner;
pub mod signing;
pub mod status;
pub mod submodules;
pub mod timeline;
pub mod tree;
pub mod undo;
pub mod validate;
pub mod worktrees;

pub use repo::Repo;
pub use runner::Git;
