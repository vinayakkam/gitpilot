# CLAUDE.md — GitPilot project instructions

> Read this file and `DEVELOPMENT.md` before making substantial changes.
> `DEVELOPMENT.md` holds live status; this file holds stable architecture and conventions.

## Project overview

GitPilot is a cross-platform (Windows + Linux) desktop Git manager. It manages multiple
repositories, shows working-tree changes and diffs, stages/unstages (file and hunk level),
commits, browses history, manages branches and remotes, runs fetch/pull/push, generates
optional AI help (commit messages, explanations, pull request descriptions, conflict
suggestions), works with GitHub (sign-in, clone from your list, pull requests), and launches
Claude Code in a repository.

Audience: beginners who want Git explained, and experienced developers who want a fast,
precise GUI. Core principle: make Git understandable, make risky operations safe, feel like
real desktop software.

Stack: Tauri 2 (Rust) · React 19 · TypeScript (strict) · Vite · Tailwind CSS 4 · Lucide icons ·
SQLite (rusqlite, bundled) · OS keychain via `keyring`. Supported OS: Windows, Linux.
(macOS is not a target; code avoids blocking it but nothing is tested there.)

## Architecture

```
React UI ──invoke()──▶ Tauri commands (src-tauri/src/commands/*) ──▶ domain modules
                                                                      ├─ git/      (runs the git executable)
                                                                      ├─ db.rs     (SQLite: repo registry)
                                                                      ├─ settings.rs (JSON settings file)
                                                                      ├─ diagnostics.rs (Copy diagnostics; settings export/import)
                                                                      ├─ secrets.rs  (OS keychain)
                                                                      ├─ ai.rs       (AI providers + prompts)
                                                                      ├─ github.rs   (GitHub API, device-flow sign-in)
                                                                      ├─ github_pr.rs (PR review, merge, issues)
                                                                      ├─ editors.rs  (code editors, terminal here)
                                                                      ├─ cli.rs      (terminal launch, version probe for CLIs)
                                                                      ├─ native.rs   (Linux: install the coding tools without Node.js)
                                                                      ├─ agents.rs   (coding agents running in a repository, for Files' Live tab)
                                                                      ├─ claude_sessions.rs (Claude Code sessions/subagents and their models, from its transcripts)
                                                                      ├─ claude_code.rs / opencode.rs (coding assistants)
                                                                      ├─ extend.rs   (installing the tools, their MCP servers)
                                                                      ├─ mcp.rs      (`gitpilot mcp`: GitPilot as a read-only MCP server)
                                                                      ├─ signing_keys.rs (SSH/GPG keys that can sign)
                                                                      ├─ watch.rs    (auto-refresh file watcher)
                                                                      ├─ token_burner.rs (Token burner's AI planner, Windows voice typing)
                                                                      ├─ remote/     (remote control: crypto, relay, dispatch, guard, approval, control)
                                                                      └─ updates.rs  (install kind; Arch updates through pacman)
```

### Git execution layer (`src-tauri/src/git/`)
- `runner.rs`: the ONLY place processes for git are spawned. Uses `tokio::process::Command`
  with an argument vector — never a shell, never string concatenation. Sets
  `GIT_TERMINAL_PROMPT=0`, `GIT_LITERAL_PATHSPECS=1` (file names are never globs),
  `LC_ALL=C` (stable error text for classification), `GIT_OPTIONAL_LOCKS=0` for reads,
  null stdin (unless a patch/message is piped), a timeout, and `CREATE_NO_WINDOW` on Windows.
- `locate.rs`: finds git (settings override → PATH → common Windows install dirs).
- `status.rs` (porcelain v2 `-z` parser), `diff.rs` (unified diff parser + hunk
  extraction), `log.rs`, `refs.rs` (branches, remotes, stashes parsers), `repo.rs`
  (`Repo`: status, staging, commits, branches, remotes, sync), `everyday.rs` (amend/undo,
  tags, partial discard), `explore.rs` (blame, compare, image previews), `rewrite.rs`
  (conflict blocks, interactive rebase, reset, backups), `eol.rs` (line-ending guard),
  `pulls.rs` (checking out GitHub pull requests), `assist.rs` (diffs and commit lists sent to AI),
  `reflog.rs` (Recover: HEAD reflog with lost commits marked),
  `preview.rs` (what a merge or rebase will do, before it runs), `undo.rs` (undo the last pull/merge/rebase/cherry-pick/reset),
  `signing.rs` (signing config, allowed signers, signature status), `lfs.rs` (Git LFS),
  `submodules.rs`, `worktrees.rs`,
  `tree.rs` (one folder of the working tree at a time, for the file explorer),
  `attribution.rs` (which commits behind a file's lines credit an agent),
  `timeline.rs` (one file's history across commits, `--follow` across renames),
  `validate.rs` (input validation), `errors.rs` (stderr → `ErrorKind` classification),
  `redact.rs` (strips credentials from URLs/output before anything reaches the UI).
- Commands take a `repo_id`, never a path. The backend resolves the path from the
  registry, so the frontend cannot point git at arbitrary directories. File paths are
  validated as relative, no `..`, and always passed after `--`.
- Mutating operations on one repo are serialized by a per-repo async mutex (`state.rs`).

### Persistence
- `db.rs`: SQLite at `<app_data_dir>/gitpilot.db`. Table `repos`. Recents = `last_opened_at`.
  Nothing that Git can answer reliably is stored.
- `settings.rs`: `<app_config_dir>/settings.json`, typed `Settings` struct with serde defaults
  (missing/unknown fields tolerated).
- `secrets.rs`: AI API keys and the GitHub token in the OS keychain (Secret Service on Linux,
  Credential Manager on Windows). Never in settings.json. Env var fallback (read-only):
  `GITPILOT_AI_API_KEY`, `OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` (Claude Code
  uses its own sign-in); GitHub: `GITPILOT_GITHUB_TOKEN`, `GH_TOKEN`, `GITHUB_TOKEN`.

### AI (`ai.rs`)
Provider enum: `OpenRouter` (default; `/chat/completions`, `/models`, `/key`), `ClaudeCode`
(runs the user's signed-in Claude Code CLI headless — see `claude_code::print`), `Anthropic`
(Messages API) and `OpenAiCompatible` (OpenAI, local servers like Ollama/LM Studio that speak
`/v1/chat/completions`). Every feature goes through `ai::complete` (one system + user prompt).
Features: commit messages (staged diff only), explain a commit or one file's changes, pull
request title/description (branch commits + diff since the base), conflict suggestions (the
conflict blocks with a few lines of context). Files matching sensitive patterns (`.env*`,
keys, certs) are excluded and input is size-capped. Replies are parsed strictly; failures
return errors — never fabricated output. AI is off by default and needs the privacy
acknowledgement (`ai_ctx` in `commands/assist.rs`).

### GitHub (`github.rs`, `git/pulls.rs`, `features/github`)
github.com only, via api.github.com (REST + one GraphQL query for pull requests with checks and
review state). Sign-in: OAuth device flow (client ID from Settings → GitHub, else built in with
`GITPILOT_GITHUB_CLIENT_ID` at compile time; the device code stays in the backend) or a personal
access token checked with `/user` before it is stored. Git operations never use this token:
clone/fetch/push keep using the user's credential helper or SSH. Pull request checkout: same-repo
PRs become their tracking branch; fork PRs are fetched from `refs/pull/<n>/head` into `pr-<n>`;
existing branches are only fast-forwarded (`update-ref` with the old value).

### Coding assistants (`cli.rs`, `claude_code.rs`, `opencode.rs`)
`settings.assistantTool` picks Claude Code or OpenCode for the Assistant (`assistant_launch`).
Each tool is found from its settings path, then PATH, then known per-OS install locations
(`cli::locate`). Launch = a terminal in the repo directory running the tool (`claude [prompt]`,
`opencode --prompt <prompt>`; the prompt is one argv entry, never a shell). Linux tries the
configured terminal, `$TERMINAL`, then common emulators; Windows opens a new console.
Claude Code is also an AI provider (`claude_code::print`); OpenCode isn't.

### Remote control (`src-tauri/src/remote/`, `remote/`, `features/remote`, `features/computers`)
No account and no token anywhere. One pairing key, held only in the OS keychain, gives both ends the
relay channel id, the two mailbox secrets and the device id (all HMAC-SHA256 of the key), so the
channel can be recreated after the relay forgets it. The relay is a dumb two-mailbox post box on the
user's own host (Flask, no database, no disk) and only ever sees AES-256-GCM envelopes it cannot
read; the routing fields are the AAD.
- `crypto.rs`: seal/open, replay guard, ±300 s clock window. `relay.rs`: the client (polling,
  backoff, secret scrubbed from errors). `dispatch.rs`: the allowed commands onto `Repo`, by repo id,
  sensitive files refused, push needs `confirmed`.
- `guard.rs`: per device, 60 commands and 20 changes a minute, plus the last answers kept for three
  minutes so a resent message is answered rather than done twice. Checked **before** the replay guard.
- `approval.rs`: commit/pull/push need the device's permission (`settings.remote…allow`, chosen at
  pairing) or a question on the computer, which refuses after 30 s. `Decision::Always` writes the
  permission back.
- `control.rs`: this computer driving another one (the same envelopes, the other direction).
- The activity log lives in SQLite (`db.rs`, last 500) and records the command name, the repository
  name and the outcome — **never** a commit message, a file path or anything from a diff.
- `remote/` is the phone web app (WebCrypto, published to `olittechnologies.co.in/remote/`).
  `docs/REMOTE_CONTROL.md` holds the protocol and the threat model.

### Type-safe IPC
Rust structs derive `ts_rs::TS`; `cargo test` exports TypeScript definitions to
`src/bindings/` (env `TS_RS_EXPORT_DIR` is set in `src-tauri/.cargo/config.toml`).
`src/lib/api.ts` wraps every `invoke` with typed signatures using those bindings.
**After changing a serialized Rust type, run `cargo test` and commit the regenerated bindings.**

### Errors
Every command returns `Result<T, AppError>`. `AppError` serializes as
`{ kind, message, detail }`: `kind` is a stable machine code (`gitNotFound`, `missingIdentity`,
`authFailed`, `pushRejected`, `conflict`, `locked`, …), `message` is a plain-language sentence,
`detail` is redacted raw stderr for the "Technical details" disclosure. UI shows
`message`, never only raw output.

## Project structure

```
src/                     React app
  bindings/              generated TS types (ts-rs) — do not edit by hand
  lib/                   api.ts (invoke wrappers), errors, format helpers, hooks
  store/                 app-level state (React context)
  components/ui/         design-system primitives (Button, Dialog, Menu, Tooltip, …)
  components/layout/     Sidebar, RepoToolbar, Toaster
  features/<area>/       onboarding, repositories, overview, changes, diff, compare,
                         history, explorer, branches, remotes, sync, assistant,
                         settings, remote, computers, fun, burner, updates, palette
  styles/                tokens.css (design tokens, light/dark), base.css
src-tauri/
  src/commands/          #[tauri::command] fns grouped by area
  src/git/               git layer (see above)
  src/remote/            remote control (see "Remote control" below)
  tests/                 integration tests on temporary repositories and stub relays
  capabilities/          Tauri permission set (kept minimal)
```

## Development commands

Verified in session 1 on Ubuntu 24.04 (Node 22.22, Rust 1.97, git 2.43) unless marked *(unverified)*.

```bash
npm install                        # install JS deps
npm run tauri dev                  # run the desktop app with hot reload (not run headless; equivalent build verified)
npm run dev                        # Vite only (UI without backend — invoke() will fail)
npm run typecheck                  # tsc --noEmit
npm run lint                       # eslint
npm test                           # vitest (frontend unit/component tests)
npm run build                      # typecheck + production frontend build
cd src-tauri && cargo fmt --check  # Rust formatting
cd src-tauri && cargo clippy --all-targets -- -D warnings
cd src-tauri && cargo test         # unit + integration tests (needs git on PATH); regenerates bindings
npm run tauri build                # release build + bundles for the current OS
npm run tauri build -- --bundles appimage,deb   # Linux packages
npm run tauri build -- --bundles nsis,msi       # Windows installers — must run on Windows (unverified)
npm run tauri build -- --debug --no-bundle      # debug binary with embedded frontend (used for QA)
```

Linux build deps (Debian/Ubuntu): `libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev
libayatana-appindicator3-dev librsvg2-dev libdbus-1-dev build-essential file`.

## Coding conventions

- TypeScript: `strict`, `noUncheckedIndexedAccess`, no `any`. Components are function
  components, one per file, PascalCase file names. Feature code lives in `features/<area>`.
  Shared primitives in `components/ui` only.
- Never call `invoke` directly from components — go through `lib/api.ts`.
- Rust: `cargo fmt`, clippy clean with `-D warnings`. Commands are `snake_case`
  verbs grouped by area (`repo_add`, `status_get`, `stage_paths`, `branch_create`, …).
  Command fns stay thin; logic lives in `git/`, `db.rs`, etc. and is unit-tested there.
- Security: no shell invocation; validate every frontend input in Rust; redact URLs
  and output; never log secrets; Tauri capabilities stay minimal (dialog open,
  clipboard write-text, opener for https URLs only).
- Destructive operations require an explicit confirmation dialog that names the
  consequence; the backend command also requires an explicit flag (e.g. `force: true`).
  No force-push without `--force-with-lease` and a second confirmation. No auto-stash.
- Styling: Tailwind utilities backed by CSS variables in `styles/tokens.css`. Use semantic
  tokens (`bg-surface`, `text-muted`, `text-added`, …), never raw hex in components.
  Radius: 4px controls, 6px overlays. No gradients, no decorative shadows (overlays only).
  Status is always icon/letter + color, never color alone. Sentence case for all copy.
- Tests: Git logic is tested against real temporary repositories (`tempfile`), never
  against the developer's repos. Frontend tests use vitest + Testing Library with
  `lib/api` mocked at the module boundary.

## Current implementation state

See `DEVELOPMENT.md` → "Feature tracker", "Current implementation details" and "Known issues" for
the authoritative status. In short (0.8.0): all core features are implemented and verified on Linux,
and on Windows by the user (up to 0.4.0); AI: Claude Code provider verified live, the others not.
0.4.2 (GitHub, AI help), 0.4.5 (windows, worktrees, submodules, LFS, signing, OpenCode) and 0.5.0
(Arch in-app updates, PR review, issues, GitHub over HTTPS, Recover, content search, auto-fetch,
editors/merge tool, tips, large-repo speed, accessibility) are unit/integration-tested; see
DEVELOPMENT.md for what still needs a real run. 0.7.x (remote control from a phone) was paired and
used from a real phone; 0.8.0 (asking before risky commands, control between computers, Files, the
per-file timeline, Antigravity) is unit/integration/component-tested but has not been run in
the real app or against real hardware — see Known issues #17. 0.8.5 (installing the coding tools,
their MCP servers, `gitpilot mcp`): command shapes, installs and the MCP handshake were run against
the real tools on Linux in throwaway homes and npm prefixes, and the Rust suite passed on Windows CI;
not clicked through in the app, and not used on a real Windows machine — see Known issues #22. 0.8.9 (merge/rebase preview, Undo the last operation)
was run in the real interface against the real git layer on a demo repository, not in the installed app — see #27.

Environment notes: `cargo test`/`cargo clippy` rebuild `target/debug/gitpilot` in dev-server mode (it
loads http://localhost:1420), so for manual runs use `npm run tauri dev` or a `tauri build` output.

Key decisions:
- Repo ids instead of paths across IPC (security boundary).
- Hunk- and line-level partial staging with `git apply --cached [--recount]` on patches the
  backend regenerates itself, byte-exact (frontend sends the hunk header + selected line indices).
- Network git (clone/fetch/push) runs in its own process group so cancellation stops helpers too.
- `GIT_EDITOR=:` for every git call: GitPilot never opens an editor.
- Pre-release tags (0.8.6-1): a version with a `-` part is published by `build-installers.yml` as a GitHub pre-release,
  so `releases/latest` (the updater) never serves it. Use a number (`0.8.6-1`): the MSI accepts only a numeric
  pre-release part. CI rewrites the Arch `pkgver` with `_` and points `source` at the hyphenated `.deb`.
- Agent credit (`attribution::agent_for`) reads the author name and address whole, and the message **only** through
  `is_credit_line`; product names in prose ("install Claude Code") are not credits.
- Pre-releases (0.8.2): `settings.prereleaseUpdates`. The updater plugin only ever sees the newest
  full release, so when the switch is on the frontend also asks `update_newest`, which filters the
  public release list with `updates::newest_of`. A pre-release is offered as a download, never
  installed in place. `updates::newer_than` compares versions by number, and treats `0.9.0-beta.1`
  as older than `0.9.0`.
- Updates: `tauri-plugin-updater`, endpoint `releases/latest/download/latest.json`, minisign public key in
  `tauri.conf.json`. `createUpdaterArtifacts` is false in the config and switched on by CI only when
  `TAURI_SIGNING_PRIVATE_KEY` exists. `scripts/make-latest-json.mjs` builds the manifest. The Arch package
  writes `/usr/share/gitpilot/package-manager` so the app defers to pacman (`src-tauri/src/updates.rs`).
  The app version shown in the UI comes from `package_info()` (same value the updater compares).
- Windows installer art lives in `packaging/windows/` (regenerate with `art-src/make-art.sh`).
- Dialogs: use `autoFocus` on the intended control; `Dialog` moves focus there after `showModal()`.
- Discarding untracked files moves them to the OS trash; discarding tracked changes first
  copies the current file to `<app_data_dir>/discard-backups/<timestamp>/`.
- Pull defaults to `--ff-only`; merge/rebase are explicit settings.
- Accent colour: `settings.accent` (preset id or hex). `src/lib/accent.ts` writes accent tokens as inline CSS variables on `<html>`; "blue" writes none so `tokens.css` stays authoritative. Never hard-code accent hex in components.
- Line-ending guard (`git/eol.rs`): flags staged CRLF in LF repositories before commit; fixes by rewriting the index blob (`hash-object --no-filters` + `update-index --cacheinfo`) and the backed-up working file. `.gitattributes` rules are prepended, never appended.
- AI providers: OpenRouter (default), Claude Code (user's Claude account via `claude -p`, no tools, empty temp cwd, input on stdin), Anthropic, OpenAI-compatible. `Settings::migrate()` + `settings_version` upgrade old settings files.
- Fetch freshness comes from `FETCH_HEAD` mtime, not stored state.
- External links: always `openLink()` from `src/lib/links.ts` (never `openUrl` directly). The opener capability is scoped to `https://*`; a URL outside the scope fails and shows a Copy link toast.
- History rewriting (`git/rewrite.rs`): every reset / commit edit first saves a backup ref under `refs/gitpilot/backups/<ms>-<branch>` (uncommitted tracked changes under `refs/gitpilot/wip/`, labels under `refs/gitpilot/labels/`). Restore backs up the current state first. Interactive rebase runs from a generated todo (`build_todo`), never an editor.
- AI conflict suggestions are applied with `conflict_apply_text`, which replaces a block only if
  it still matches the text the AI saw (`rewrite::replace_block_text`).
- Settings sections can be opened directly: `openSettings("ai" | "github" | …)` in the store.
- Multiple windows: the main window is `main`; a repository window is `repo-<id>` and reads its
  repository from the label (`lib/windows.ts`), not the URL. Only the main window remembers the
  last repository and checks for updates at startup. `settings_save` emits `settings-changed` to
  all windows. Watches are recorded per window (`AppState::note_watch`) and released when a
  window is destroyed. Clone cancellation keys are `clone:<label>`.
- Commit signing writes `commit.gpgsign`, `tag.gpgsign`, `gpg.format`, `user.signingkey` in the
  chosen scope; SSH keys are added to `<app_data_dir>/allowed_signers`, set as
  `gpg.ssh.allowedSignersFile` only when the user has none. Signature status is computed per
  commit in the details pane, not for the log.
- LFS detection reads `.gitattributes` itself, so it works without git-lfs installed.
- CI: no checks on push or PRs (the user tests by hand). `build-installers.yml` (tags `v*` and
  manual runs) runs the checks before building: the Linux job runs typecheck, lint, vitest and
  `cargo test`; the Windows job's `cargo test` must pass before its installers are built.
- Lint: `no-restricted-globals` forbids `status`/`name`/`event` (browser globals that look like
  variables).
- Arch updates (0.5.0): CI signs the `.pkg.tar.zst` and `latest.json` lists it as `linux-x86_64-pacman`.
  When the package-manager marker says pacman, the frontend checks with that target and calls
  `update_install_pacman`, which downloads (signature checked by the updater plugin) and runs
  `pkexec pacman -U --noconfirm --needed`. Never the updater's own installer (it would use dpkg).
- GitHub over HTTPS (0.5.0): `settings.github.useForHttps` (default on) makes `AppState::git()` attach
  the token as `http.https://github.com/.extraHeader` via `GIT_CONFIG_COUNT/KEY/VALUE` env vars
  (`Git::with_github_token`). The token is cached in `AppState` and forgotten on sign-in/out.
  `redact.rs` strips `Authorization:` values.
- Background git (auto-fetch): `Git::non_interactive()` clears askpass helpers and sets
  `GCM_INTERACTIVE=never`, `SSH_ASKPASS_REQUIRE=never`, `credential.interactive=false`;
  `sync_fetch(quiet: true)` gives up if the repo lock is held. Interval: `settings.autoFetchSeconds`
  (0/15/30/60/300/900/1800; settings version 3 migrated 0.5.0's `autoFetchMinutes`). After a fetch,
  `useAutoFetch` checks the branch's pull request (at most once a minute) and notifies on check/review changes.
- Force-deleting a branch first saves its tip with `backup_at` ("deleted branch <name>"). Branches → Recover
  lists reflog entries and backups together (`recoverRows`); there's no separate Backups section.
- `DiffViewer` `notes` (old/new line number) put comments under their line; PR line comments use it.
- `Dialog` returns focus to the element focused before it opened.
- Tooltips: `TitleTooltips` (mounted once in App) shows every `title` attribute in the app's style;
  prefer plain `title` over wrapping in `Tooltip` for simple hints.
- The changed-file list is an ARIA grid (rows, rowgroups, gridcells), virtualized above 300 files.
  Component tests call `expectNoAxeViolations()` (`src/test/axe.ts`) for new views.
- PR collaboration (0.6.0): line comments use `line` + `side` at the reviewed head SHA; replies go to the thread's
  first comment (`PullComment.replyTo`); suggested changes are GitHub's ```` ```suggestion ```` block, shown with
  `showSuggestions`. Re-run covers GitHub Actions only (`actions/runs?head_sha=` + `rerun-failed-jobs`).
- Desktop notifications: only via `notifyDesktop` (`src/lib/desktopNotify.ts`), only when no window has focus,
  only when `settings.desktopNotifications`; capability grants is-permission-granted, request-permission, notify.
- Fun mode: `useFunGate().gate(kind, run)` wraps an action; scenes in `features/fun/FunGate.tsx` use tokens only
  and always offer a skip button.
- There is no Graph view. 0.8.0 drew the repository as a tree and 0.8.1 rebuilt that drawing; neither
  earned its place, and in 0.8.2 the view, its layout (`src/lib/tree.ts`) and its tokens were deleted.
  `src/lib/graph.ts` stays: it is the lane layout History draws down its side. If a picture of the
  repository is ever wanted again, it starts from History's lanes, not from a tree.
- Remote control has one switch per command per device (`RemoteAllow`, `Need::ALL`). `Need::asks()` is
  only the three that cannot be undone; the other four refuse on the spot when off, because the user
  already answered by turning them off.
- Agent credits (`git/attribution.rs`): `file_attribution` classifies the file first
  (`AttributionGap`) -- no commits, never committed, missing, binary, submodule, empty -- because
  `fatal: no such path 'x' in HEAD` is the same message for a brand-new file and for a typo, and
  only one of those deserves a red box. `credit_scan` / `credit_strip` take agent credit lines back
  out of commit messages through `rebase_interactive`, so the backup ref and every safety check are
  the ones Edit commits already uses; `Signed-off-by` is never a credit.
- `src-tauri/src/extend.rs` sets up the coding tools and their MCP servers (switched on in 0.8.5;
  0.8.3 shipped it behind a constant that has since been removed).
  Four rules hold the module together and should survive:
  1. A package manager with a fixed argument vector (`npm install -g <pkg>`, `winget install
     --id OpenJS.NodeJS.LTS`), never a script downloaded and piped into a shell, and never a
     shell at all — the documented one-liners for both tools do exactly that, and GitPilot does
     not do it on somebody's behalf.
  2. Each tool is told about a server by **its own command** (`claude mcp add-json … --scope
     user`, `opencode mcp add … --global --`), never by GitPilot rewriting that tool's
     configuration file. Those files hold the user's own work. Reading them to *list* what is
     registered (`servers_in`) is safe and is all that is done directly with them.
  3. npm and a freshly installed tool are looked for where an installer puts them (`npm_known`,
     `tool_known`) as well as on PATH, because after installing Node this process's PATH is the
     one it started with and will not have changed. After an install the tool is then *run*,
     because a package manager saying it worked and a command that runs are different things.
  4. Every action returns `InstallReport`s — what ran, whether it worked, the end of the output,
     failures included — so a half-finished install says which half and can be finished by hand.
  Node.js is installed with winget on **Windows only**: elsewhere GitPilot says what to install
  rather than reaching for sudo. A desktop Git client does not install system packages.
  Found by running the real tools (0.8.5), and easy to undo by accident:
  - npm 12 skips install scripts on `install -g`; both packages need theirs to place their real
    binary. `install -g <pkg> --allow-scripts=<that package>` -- only that package. npm 10/11 ignore
    the flag. `version_of` requires a zero exit, and the run check asks the copy in `npm prefix -g`.
  - OpenCode 2.2 has `mcp add` and **no `mcp remove`**; `can_remove()` is false and the page says
    where to remove by hand. Its `mcp add` silently overwrites a same-named server, so `mcp_add`
    refuses a name `servers_of` already lists (for both tools).
  - OpenCode configs exist in two layouts: `mcp.servers.<name>` (what 2.2's `mcp add` writes) and
    `mcp.<name>` (1.x, docs, real users' files). `servers_in` reads both.
  - On Windows a `.cmd` npm shim is bypassed for the package's own `bin/<tool>.exe`
    (`behind_shim`), so JSON arguments never pass through `cmd.exe`.
  **Still unverified** (Known issues #22): winget's `OpenJS.NodeJS.LTS` on a clean Windows, and
  any of this on Windows at all.
- `gitpilot mcp` (`src-tauri/src/mcp.rs`, dispatched in `main.rs` before Tauri starts): newline-
  delimited JSON-RPC on stdio, the `initialize` handshake (2024-11-05 .. 2025-11-25; 2026-revision
  clients probe `server/discover`, get -32601 and fall back). Tools are `extend::MCP_TOOLS`, all
  read-only, repo by registry id or name. It opens the app's own registry and settings via
  `dirs::{data,config}_dir()/<identifier>` -- the same rule Tauri uses -- builds its `Git` without
  the GitHub token (no keychain access from an agent's process) and `non_interactive()`, refuses
  `ai::is_sensitive` files, caps answers at 48 KiB. Tool failures are results with `isError`, not
  JSON-RPC errors, so the agent can read them. `register_self` registers `$APPIMAGE` when set,
  else `current_exe`. Verified with the real Claude Code (`claude mcp list` → Connected).
- The sidebar's sections come from `arrangeSections` (`components/layout/Sidebar.tsx`) over
  `settings.sidebar`: a section nobody arranged keeps its default place rather than being flung to
  the end, and the section currently open is never hidden out from under the user.
- The attribution check reads commits, never code: trailers, bot addresses and product author names
  (`git/attribution.rs`). A repository with no such lines reads as entirely human, which is correct.
- File-format colours are tokens (`--file-code`, `--file-markup`, …); the icon carries the meaning, so
  the colour is never the only signal.
- - Update notes: `latest.json` gets plain text (`scripts/notes.mjs`) because older versions display it raw; `ReleaseNotes` renders both plain and Markdown.
- Release notes (0.8.6): the GitHub release body is `scripts/release-notes.mjs` — a download table, a pre-release
  notice when the version has a `-`, then the version's `CHANGELOG.md` section (`changelogSection`, which no longer
  lets `## 0.8.6` match `## 0.8.6-1`). No section, no release: the Linux job checks it first.
- Remote control permissions are chosen at pairing (`pair_start(state, name, allow)`), not afterwards: a device
  meant to run while nobody is at the computer must be set up that way on purpose. `approval::check` waits 30 s
  and then refuses; `guard::Sentry::answer_for` is consulted **before** the replay guard, so a resent envelope
  gets the first answer back instead of doing the work twice.
- `AppState` names no Tauri type. It holds an injected notifier closure (`set_notifier`), because an `AppHandle`
  field pulled the webview runtime into the integration-test binary and it failed to start on Windows.
- The file explorer reads one folder per request (`git/tree.rs`): `ls-files` for tracked-ness and
  `ls-files --others --ignored --directory` for ignores, both scoped by a pathspec. Change state is not asked
  for — the frontend takes it from the status it already holds.
- `git/timeline.rs` has no page offset: git's `--follow` silently ignores `--skip`, so "show older" asks for a
  longer list. Each row carries the path the file had at that commit, which is the path the per-commit diff needs.
- Direct installs (0.8.6, `native.rs`): on Linux `extend::install` defaults to `InstallMethod::Direct` — the
  maker's own build, its published checksum checked while streaming, Claude Code set up by its own `install`,
  OpenCode's `package/bin/opencode` (and nothing else) taken out of the registry tarball into `~/.opencode/bin`. No
  shell, no sudo, no profile edits; a mismatched download is deleted. Hosts are fixed constants and OpenCode's package
  name must be one of `OPENCODE_PACKAGES`.
- MCP servers (0.8.6): `NewMcpServer { name, transport: McpTransport::{Stdio, Remote}, secrets }`. `secrets` are masked
  (`extend::mask`) in every plan and report; the tools themselves still store them in their own files. OpenCode's
  `--env`/`--url`/`--header` are checked against its `mcp add --help` first. Config reading tolerates JSONC.
- Documents open in the system's default app only through `file_open_default`, and only for
  `editors::DOCUMENT_EXTENSIONS` (never a script or a program); `useExternalTools().openFile` picks editor or viewer.
- Token burner mode (0.8.6) is Files' Live tab, not a dialog: `useLiveWatch` + `LivePanel`. Which agent is writing
  comes from `agents.rs` (process list: name or package marker, cwd inside the repository, one per agent and
  folder) -- evidence of who is *running there*, never of who wrote which byte, and worded that way
  (`agentFor`: closest folder wins). Only names/pids/start times/folders cross IPC, never a command line.
- Which model is writing (0.8.7, `claude_sessions.rs`): the process list sees one `claude` however many subagents
  it runs, so Claude Code's own transcripts are read (`~/.claude/projects/<key>/…`, subagents under
  `<session>/subagents/`). A change is credited to the writer whose Write/Edit named that file within two minutes
  (`whoFor`), else to the process list as before. Only the model, the subagent's description/type and repo-relative
  paths cross IPC -- never a prompt, a reply or file content. A subagent's badge is its model's initial.
- Token burner's "say what to do" bar (0.8.8, `features/burner`, `token_burner.rs`; the Live tab is in
  `features/explorer`, and each has its own window event): the pointer presses the app's **real** controls, found by
  `data-burner` attributes, and never calls git itself, so every guard and dialog still applies. Keep `data-burner` when
  moving a button. Steps are the closed list `BurnerStep`: nothing in it can discard, delete, reset, rebase or
  force-push, and nothing should be added that can. `read.ts` reads instructions locally; only what it can't read
  goes to `token_burner_plan` (AI on and acknowledged), and `parse_plan` refuses a step that doesn't round-trip exactly.
  Commit, pull and push wait in `agree()`; a yes is void if what was shown changed. `hand.ts` tells the user's
  input from the pointer's by `isTrusted`. A dialog GitPilot opens itself is always left to the user.
- A dialog opened from a menu must live outside the menu, which unmounts when it closes (`useBranchSwitch`).
- Antigravity 2's "Antigravity" is the agent hub, not an editor: `editors::is_agent_hub` (an `app.asar` without
  `resources/app/product.json`) keeps it out of editor detection; the IDE is "Antigravity IDE".
- Undo (0.8.9, `git/undo.rs`): pull, merge, rebase and cherry-pick call `undo_mark` (a backup under
  `refs/gitpilot/backups/`) before they run and `undo_finish` after, which returns an `UndoPoint` only if the branch
  moved and the operation finished, and deletes the backup if it didn't move. Reset reuses `reset_to`'s own backup
  (`reset_undoable`). `undo_operation` needs `confirmed`, refuses unless the current branch is the point's branch and
  HEAD is still its `after` (anything since would be lost; that is Recover's job), backs up where the branch is first, and moves with `reset --keep`
  (never `--hard`; soft/mixed resets are undone with soft/mixed), then re-applies a hard reset's saved wip. The Undo
  toast shows whatever the success-notification setting: it is the way back. The phone's pull offers no Undo.
- Merge/rebase preview (0.8.9, `git/preview.rs`): reads only. Conflicts come from `git merge-tree --write-tree
  --name-only` (Git 2.38+); anything staged blocks a merge that isn't a fast-forward, as Git refuses it; `conflicts: None` means "couldn't check" and must never be shown as "no conflicts". The
  Merge/Rebase button stays off while the preview is missing, stale (another branch) or says Git would refuse.
- Release notes may carry pictures: `<img>` lines in a `CHANGELOG.md` section go to the GitHub release body as they
  are, and `plainNotes` / `parseNotes` drop image-only lines (older versions would show them as text). Pictures live in
  `docs/media/<version>/` and are linked at the tag (`raw.githubusercontent.com/…/v<version>/…`).
- `settings_save` keeps `remote` and `last_repo_id` from the backend (`Settings::keep_backend_owned`): a window's copy
  of remote control's state goes stale, and saving it would undo an unpairing or an "Always allow". Change remote
  control only through its own commands.
- Settings export/import (0.9.0, `diagnostics.rs`): the export leaves out `remote`, program paths and `last_repo_id`, and
  an import keeps this computer's. The backend writes the file to Downloads (no save-dialog capability). Copy
  diagnostics scrubs everything with `redact_text` and the home folder; the frontend's error log
  (`lib/recentErrors.ts`, filled by `notify`) lives in memory only.
- The merge preview follows `merge.ff` and `branch.<name>.mergeOptions` (`ff_policy`), as `git merge` does:
  `fastForward` is false when Git will make a merge commit anyway, and `ffOnlyRefused` keeps Merge off.
- Versions compare as semver (`updates::compare_versions`): `0.8.6-2` is newer than `0.8.6-1`, `+build` is ignored.
- `file_open_default` refuses symlinks and anything resolving outside the repository.
- Partial staging/discarding is keyed by `Hunk.fingerprint` (FNV-1a of the raw hunk bytes) as well as the header: a
  hunk rewritten in place keeps its `@@` line. The frontend must send the shown hunk's fingerprint. In
  `patch_for_lines`, a "\ No newline" marker may only follow the last line of its side (`without_stray_markers`).
- PR checkout never moves a branch that is checked out in another worktree (`pulls::worktree_with`).
- Test collection is limited to `src/**` and `remote/src/**` in `vite.config.ts`: a git worktree under `.claude/`
  is a second copy of every test file.

## Session continuity rules

1. Read `CLAUDE.md` before making substantial changes.
2. Read `DEVELOPMENT.md` for the latest status.
3. Inspect `git status` and the relevant source files.
4. Verify the documented state matches the code.
5. Continue from the actual current state, not assumptions.
6. Preserve existing working functionality.
7. Update both documentation files when significant implementation changes occur.
8. Never claim a feature is complete unless it is actually implemented.
9. Never claim a test passed unless it was run and passed.
10. Record unresolved issues and the exact next step before ending a substantial session.

Update these files incrementally; do not rewrite them from scratch.
