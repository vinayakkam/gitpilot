# DEVELOPMENT.md — GitPilot living tracker

## Current status

- **Phase:** 6 — reliability and refinement (implemented on Linux and Windows; Windows verified by the user)
- **Overall:** core Git workflow, branches, remotes, sync, AI provider integration, Claude Code integration and settings are implemented and verified on Linux against real repositories. Linux packages (deb, AppImage) build and launch.
- **Current working area:** 0.9.0, the release candidate (session 25, branch `release/0.9.0`, started from `fix/undo-preview`; not tagged). Before that: fixes after 0.8.9 (session 24b, PR #35). Before that: 0.8.9
  (session 24, released as `v0.8.9`): merge and rebase preview, and Undo for the last pull, merge, rebase, cherry-pick or reset. Before that: 0.8.8 (session 23, released as `v0.8.8`): Token burner's "say what to do" bar, and fixes to
  the toolbar's branch switch and the token burner. Before that: 0.8.7 released (session 22, branch `release/0.8.7`, tag `v0.8.7`; PR left for the user to merge): fun mode scenes for branch
  (highway exit), tag (flag) and stash (box on a shelf) plus milestone fireworks; token burner with burn rate,
  sparkline, per-agent tallies, activity, pause/reset, and Claude Code sessions/subagents named with their model
  from Claude Code's transcripts (`claude_sessions.rs`). Before that: 0.8.6 as a full release (session 21, branch `release/0.8.6`, uncommitted): direct Linux
  installs, the MCP installer reworked, a live per-file token burner, Files' Changed view, documents in their own app,
  Antigravity IDE. Before that: 0.8.6 (session 20, branch `release/0.8.6`). The MCP server's bugs (Known issues #24) are
  fixed and go out as the pre-release `v0.8.6-1`; the simpler, beginner-friendly installer page (plan.md → 0.8.6) is
  half done (session 20, not released). Also still open: Windows hands-on for 0.8.5.
- **Most recently completed:** v0.8.5 (session 19, released 2026-12-09, PR #27) — the coding-tools setup switched on, `gitpilot mcp` (GitPilot as a read-only MCP server), npm 12's skipped install scripts handled, OpenCode's missing `mcp remove`, silent overwrite and older config layout handled, the `.cmd` shim bypassed on Windows. Before that: v0.8.3 (session 18) — the same feature merged switched off. Before that: v0.8.2 (session 18) — Graph removed; the Command line and MCP framework reframed around installing Claude Code, OpenCode and the user's MCP servers (still read-only, 0.8.5 does the writing); pre-releases with upgrade and downgrade. Before that: v0.8.1 (session 17) — “Who wrote it” answering instead of failing on files blame can't speak for, a new tree layout for Graph (nested wedges, so limbs cannot cross), the file timeline rebuilt as a timeline, Remove agent credits, Settings → Appearance arranging the sidebar, and a read-only Command line and MCP page for 0.8.5. Before that: v0.8.0 (session 16) — remote control that asks before it changes anything (per-command permissions, a 30 s wait, rate limits, an activity log, a written threat model), remote control between two computers, a file explorer with Open in editor, every file's evolution across commits, a zoomable commit graph, and Antigravity detection. Before that: v0.7.3 (session 15d) — a faster repository list and a redesigned phone app. Before that: v0.7.2 (session 15) — the phone app's endless refresh loop (a new Relay was built every time the computer's name was recorded, resetting and refetching for ever), taps dropped during a background refresh, and Forget on the phone now unpairing it on the computer too. Before that: v0.7.1 (session 15) — pairing that survives a restart (channel derived from the key), several computers in one phone app, a green dot for whether GitPilot is running, and a roomier, self-refreshing phone UI. Before that: v0.7.0 (session 15) — remote control from a paired phone: sealed envelopes over a relay the user owns, QR pairing with no account or token, nine allowed commands onto the app's own functions, Settings → Remote control, and an installable phone app at olittechnologies.co.in/remote/. **Paired and driven from a real phone by the user.** Before that: v0.6.1 (session 14) — fun mode rebuilt: animated, themed scenes that wait for the real result and play a failure (rope snaps, car rolls back and the pusher falls, dog trips, stamp smudges FAILED); heavy push car; thrown ball with a dog that runs. Before that: v0.6.0 (session 13, released) — pull request line comments, suggested changes, replies, ready for review, reviewers, labels, re-run failed checks; background fetch password notice and desktop notifications; small UI overhaul; fun mode. Before that: v0.5.1 (session 12, not released) — auto-fetch every minute by default (15 s and 30 s options), pull request check/review notices, line comments on the PR diff, all PR comments (paged), File or folder in advanced search, one Recover list with backups, focus back after dialogs, keyboard tests. Before that: v0.5.0 (session 11, merged to main as PR #5) — Arch in-app updates through pacman, pull request review + merge, issues, GitHub sign-in for HTTPS git, Recover (reflog), history content search, auto-fetch, editors/terminal/merge tool, beginner tips, large-repo speed, accessibility pass. Before that: v0.4.5 (session 10) — multiple windows, worktrees, submodules, Git LFS, commit signing + Verified, OpenCode in the Assistant; checks gate the installer builds. Before that: v0.4.2 (session 9, released as `v0.4.2`) — GitHub sign-in, clone from your repository list, pull requests (list with checks, create, check out), AI explain, AI pull request descriptions, AI conflict help. Before that: v0.4.0 — Batches A–C: everyday Git (amend, undo, tags, stash selected files, discard hunks/lines, auto-refresh), understanding code (blame, commit graph, compare any refs, image previews), conflicts and history (conflict resolver, edit commits, reset with backups) (session 8). Before that: v0.3.1 — readable update notes, Add to .gitignore (session 7)
- **Windows:** verified by the user on a real Windows machine (2026-10-21, all features working); this environment still can't build for Windows
- **Immediate next task:** merge PR #35 (`fix/undo-preview`), then open `release/0.9.0` as a PR. Before tagging
  `v0.9.0`: set the date on CHANGELOG's `## 0.9.0` heading, and click through in the installed app: Settings → General →
  Back up settings (export, then import on another computer), Settings → About → Copy diagnostics, and 0.8.9's preview
  and Undo (Known issues #27). Still open for 1.0 (plan.md → 0.9.0): the checks against real services, a keyboard and
  screen-reader pass by hand, the Windows signing certificate and GitHub OAuth app (both need the user).

## Feature tracker

Legend: [x] implemented & verified · [~] implemented, not fully verified · [-] partial · [ ] not started

- [x] Project foundation and desktop shell (Tauri 2, React 19, strict TS, Tailwind 4)
- [x] Initial setup and onboarding (open / clone / create; non-repo folder → explicit init offer)
- [x] Repository registration (SQLite; moved/deleted folders detected, relocate, remove without touching files)
- [x] Repository dashboard (Overview)
- [x] Git status integration (porcelain v2, renames, conflicts, unborn, detached, merge/rebase state)
- [x] Changed-file browser (groups, filter, multi-select, keyboard, context menu)
- [x] Diff viewer (unified/split, highlighting, virtualization, binary/empty/rename/mode/CRLF/conflict views)
- [x] Staging and unstaging (files, all, hunks, and **individual lines** via `git apply --cached --recount`)
- [x] Commit creation (multiline via stdin, identity check, hooks/signing errors surfaced, never auto-stages)
- [x] Commit history (paging, search, file history, details, per-file diffs, copy)
- [x] Branch management (create/switch/rename/delete with merged check, remote checkout, compare, upstream, stashes)
- [x] Remote management (add/edit/remove, credential redaction, `ext::` blocked)
- [x] Fetch, pull, and push (progress, ff-only default, publish, rejection explained, guarded force-with-lease; fetch/push/clone cancellable)
- [x] Merge, rebase, cherry-pick, revert with continue/skip/abort
- [x] Amend, undo last commit, tags, stash selected files, discard hunks/lines, auto-refresh (0.4.0)
- [x] Blame, commit graph, compare any refs, image previews (0.4.0)
- [x] Conflict resolver, edit commits (interactive rebase), reset with backups + restore (0.4.0)
- [~] AI commit message generation (OpenRouter default, Claude Code account, Anthropic, OpenAI-compatible). **Claude Code provider verified live in the real app.** OpenRouter/Anthropic/OpenAI request shapes unit-tested only (openrouter.ai unreachable from the build sandbox)
- [~] AI explain (commit, one file's changes), AI pull request description, AI conflict help (0.4.2): prompts/parsers unit-tested, inputs integration-tested, UI checked with a mocked backend; no live provider call yet
- [~] GitHub (0.4.2): sign-in (device flow + token), clone from your repository list, pull requests (list with checks/review, create, check out incl. forks). Parsers unit-tested, PR checkout integration-tested on a local remote and live against github.com (public fork PR), UI checked with a mocked backend; **not yet used with a real signed-in account**
- [x] Accent colours (11 presets + custom; OKLCH-derived tokens; contrast unit-tested for every preset in both themes)
- [x] .gitignore support (Add to .gitignore dialog; tracked-but-ignored files flagged with Stop tracking; integration-tested and verified in the real app)
- [x] Line-ending guard (CRLF into LF repos; detection + fix + .gitattributes; integration-tested and verified in the real app)
- [x] Claude Code integration (detection verified with real CLI 2.1.304; terminal launch verified with xterm + stand-in executable; prompt passed as one argv entry)
- [x] Application settings (persisted JSON, validated; keychain for keys with env fallback)
- [x] Error handling and safety (classified errors, plain messages + technical details, confirmations + backend flags)
- [x] Automated tests (Rust 334 unit + 72 integration on temp repos and stub relays, plus opt-in tests: live GitHub, 50 000-file status timing and a real-phone envelope; frontend 262 vitest over 55 files with axe checks — end of session 17). CI runs them only when installers are built (tags and manual runs); the Windows job stops if its tests fail
- [~] UI polish and visual QA (all main screens inspected on Linux/Xvfb, light + dark, min size; no screen-reader testing)
- [x] Windows packaging (MSI + NSIS built by `.github/workflows/build-installers.yml` on windows-latest; installed and used by the user)
- [x] Linux packaging (deb 5.1 MB and AppImage 80 MB built; AppImage launched; Arch/CachyOS `gitpilot-bin` package built with makepkg from `packaging/arch/PKGBUILD` — not yet installed on a real Arch system)
- [x] In-app updates (verified end to end for AppImage; Windows/.deb unverified)
- [~] Multiple windows (0.4.5): implemented, store/label logic unit-tested, **not yet run in the real app** (needs a desktop session)
- [x] Worktrees (0.4.5): add/list/remove/prune integration-tested, UI checked with a mocked backend
- [x] Submodules (0.4.5): list/update integration-tested with a real local submodule, UI checked with a mocked backend
- [~] Git LFS (0.4.5): detection integration-tested without git-lfs; track/untrack runs only where git-lfs is installed (CI runners), not on this machine
- [x] Commit signing (0.4.5): SSH signing + Verified integration-tested with a throwaway key; GPG key listing unit-tested, GPG signing not exercised
- [x] OpenCode in the Assistant (0.4.5): detection and `--prompt` checked against the installed OpenCode 1.18.31; terminal launch not run on the desktop
- [~] Arch/CachyOS in-app updates (0.5.0): pacman target in `latest.json`, CI signing, `pkexec pacman -U` install; manifest script and UI flow tested; **not run end to end** (needs a signed release and a real Arch install)
- [~] Pull request review (0.5.0): files, conversation, checks, comment/approve/request changes, confirmed merge at the reviewed head, delete branch, AI explain. Parsers unit-tested, UI tested with a mocked backend; **no live GitHub call made**
- [~] Issues (0.5.0): list/search/create, Start work → `123-title` branch, "Fixes #n" prefill. Unit/UI-tested only
- [~] GitHub sign-in for HTTPS git (0.5.0): header via `GIT_CONFIG_*`, github.com only, on by default. Integration-tested with `git config --get-urlmatch` (no network); not tried against a private repository yet
- [x] Recover (0.5.0): reflog with lost commits marked, Recover section, Show earlier states, force-deleted branches backed up (integration-tested)
- [x] History content search (0.5.0): `-S`/`-G`, date range, invalid regex message, matching lines marked (integration-tested)
- [x] Auto-fetch (0.5.0, 0.5.1): quiet non-interactive fetch, backoff, Pull notification; every 15 s to 30 min (default 1 min); PR checks/review notices, GitHub asked at most once a minute (integration + UI tested; PR notices not tried against GitHub)
- [~] Editors, terminal, merge tool (0.5.0): detection + line arguments unit-tested, mergetool integration-tested with a stub tool; launching real editors not run on the desktop
- [x] Beginner tips (0.5.0)
- [x] Large repo speed (0.5.0): virtualized file list above 300 files; status of 50 000 changed files 0.44 s (opt-in test)
- [x] Accessibility pass (0.5.0, 0.5.1): axe-core checks in component tests (fixed: file list roles), live region for operations, sidebar auto-collapse, app-styled tooltips for `title`, focus returned after dialogs, automated keyboard tests (dialogs, file list, Recover). No screen-reader session and no keyboard walkthrough by hand in the real app
- [~] Working with others (0.6.0): line comments from the diff (with suggested changes), threaded replies, ready for review, request reviewers, labels, re-run failed GitHub Actions jobs. Parsers unit-tested, UI tested with a mocked backend; **no live GitHub call made**
- [~] Background fetch notices (0.6.0): one notice when the remote needs a password; optional desktop notifications (`tauri-plugin-notification`). Frontend logic tested; desktop notification not shown on a real desktop yet
- [x] Small UI overhaul (0.6.0): contrast-tested tokens, grouped sidebar, roomier toolbar, reworked pull request dialog (checked with screenshots of a mocked backend)
- [x] Fun mode (0.6.0): rope, car, ball and stamp scenes before pull, push, fetch and commit; off by default, always skippable, keyboard operable
- [x] Remote control, 0.7.1: the relay channel, both secrets and the device id are HMAC-SHA256 of the pairing key, so either end can recreate the channel the relay forgot — pairing is permanent (4 unit tests, including a vector the phone app's tests pin too). Several computers per phone, each with its own name and sequence counters. `presence` on the relay drives a green dot. Phone UI: skeletons, quiet refresh every 20 s, roomier layout. Relay: claimable channels and presence (33 tests)
- [x] Remote control from the phone (0.7.0): AES-256-GCM envelopes with replay and clock checks (19 unit tests, including one opened from an envelope the phone app really produced), relay client against a stub server (15 tests), command dispatch on temporary repositories (11 integration tests), QR encoder verified with a real QR decoder (7 tests), Settings → Remote control, phone app with WebCrypto (8 tests, one opening a Rust-sealed envelope). **Paired with a real phone and used end to end (2026-11-17).** The relay runs on the user's own host and was exercised live
- [x] Remote control, 0.8.0 — asking and limits: per-device permissions chosen at pairing (`RemoteAllow`), a 30 s question on the computer for commit/pull/push with Allow once / Always allow / No (`remote/approval.rs`, 5 unit tests), a per-device rate limit of 60 commands and 20 changes a minute plus a three-minute cache of recent answers so a lost reply can't commit twice (`remote/guard.rs`, 7 unit tests), and an activity log in SQLite keeping the last 500 entries of command + repository + outcome only (`db.rs`, 3 unit tests). The sealed path itself is now integration-tested rather than just the commands behind it (30 integration tests)
- [x] Remote control between computers, 0.8.0: `remote/control.rs` (controller, resend after 15 s, give up at 45 s, 3 unit tests) and a Remote computers section; 4 integration tests against a stub relay, including one that checks nothing readable crosses it and one that a computer is allowed no more than a phone. **Not yet run between two real computers**
- [x] File explorer, 0.8.0: `git/tree.rs` — one folder per request, two index-only git reads, `ls-files --directory` for wholly ignored folders, symlinks shown but not followed (3 unit + 1 integration test); `ExplorerView` with status glyphs, filter, keyboard navigation, context menu and Open in editor (6 component tests, axe clean)
- [x] File change tracker, 0.8.0: `git/timeline.rs` — every commit that touched a file with the name it had then, `--follow` across renames, +/- counts, binary handled (6 unit + 2 integration tests); `FileHistoryPanel` shows the diff for the selected commit. No page offset, because git's `--follow` ignores `--skip`
- [x] Repository visualization, 0.8.0: `GraphView` draws every commit as a dot on its lane from the existing `layoutGraph`, windowed rendering (only the visible rows plus a margin), five zoom steps, refs on the row, and a detail panel per commit (4 component tests, axe clean)
- [x] Antigravity, 0.8.0: detected from PATH (`antigravity`, `antigravity-ide`, `agy-ide`) and the usual Windows install directories, `--goto file:line` like the rest of the VS Code family; `agy` deliberately not probed (that is the separate CLI agent)
- [x] Per-device permissions, 0.8.0: seven switches per device (`RemoteAllow`), the four that cannot lose work on by default and the three that can off; off-and-cannot-ask is refused on the spot (`Need::asks`). 5 unit + 1 integration test
- [x] Graph as a tree, 0.8.0: `src/lib/tree.ts` lays the first-parent DAG out as a real tree -- weighted angle shares, thickness from subtree size, merges drawn as the limb curving back in, a hash-derived wobble so the same repository always draws the same way, and a guard so a duplicate or a loop in the input cannot hang it (10 unit tests). `GraphView` draws it (4 component tests)
- [x] File-format icons, 0.8.0: `src/lib/fileIcon.ts` (4 unit tests) and `components/ui/FileGlyph`; family colours as new tokens in `tokens.css`
- [x] Attribution check, 0.8.0: `git/attribution.rs` reads the commits behind a file's lines for agent trailers, bot addresses and product author names (8 unit + 2 integration tests); "Who wrote it" in Files (2 component tests)
- [x] Editor detection, 0.8.0: JetBrains Toolbox and versioned install folders found through a one-segment `*` in Windows paths, plus Windsurf, Trae, VS Code Insiders, CLion, GoLand, PhpStorm, RubyMine, Rider, Android Studio, Notepad++, Emacs and Geany. An ignored test prints what the machine has
- [x] Earlier versions and skipping an update, 0.8.0: `updates::past_releases` picks the asset that matches the install kind (4 unit tests); `settings.skippedUpdate` stops one version being offered again (4 component tests)
- [x] Token burner mode, 0.8.0: types the last commit's added lines out with a cursor and a token counter. Off by default. Kashish thought this is fun
- [x] One person counted once, 0.8.1: `identity_key` groups commits by who the address belongs to (case, `+tag`, and GitHub's `<id>+<login>@users.noreply.github.com`), `nicer_name` picks the spelling meant for people to read, and the log reads `%aN`/`%aE` so `.mailmap` applies first (4 unit tests)
- [x] Who wrote it, what it can't answer, 0.8.1: `attribution_gap` classifies the file before blaming it -- no commits, never committed, not in the working tree, binary, a submodule, empty -- so each comes back as a sentence rather than `fatal:` in a red box (1 integration test covering all six, 2 component tests)
- [x] Remove agent credits, 0.8.1: `strip_credits` takes `Co-Authored-By`/"Generated with" lines for coding agents out of commit messages and leaves everything else, `Signed-off-by` included (5 unit tests); `credit_scan` / `credit_strip` go through `rebase_interactive`, so the backup ref, the clean-tree check, the merge refusal and the pushed confirmation are the same ones Edit commits uses (1 integration test, end to end on a temporary repository). In History's toolbar and under Who wrote it
- [x] Graph as a tree that doesn't tangle, 0.8.1: `src/lib/tree.ts` rewritten. Every commit owns an angular wedge and hands its children wedges inside it, the child carrying the most work keeps the middle (so a run of work is a straight limb and the trunk cannot drift), a branch eases towards its wedge over its first few commits, the arc a branch may swing is capped in pixels rather than degrees, and a plain commit is a short step while a branch, a merge or a name is a full one. 17 unit tests, two of which check that no two limbs cross on a history built to tangle. Drawn with a bark trunk, green limbs, leaves at the tips and the clicked commit's path to the root lit up (6 component tests, axe clean)
- [x] The file timeline redrawn, 0.8.1: a spine with a mark per commit, grouped by period, author initials, a change bar scaled to the biggest change in the list, and a draggable split with the diff (`HSplitter`/`usePanelHeight`)
- [x] A comfortable file explorer, 0.8.1: roomier rows, softer indent guides, Home/End and left-arrow-to-parent, Collapse every folder, a count, crumbs instead of a long path, Who wrote it and Copy name on the menu, and a filter that drops folders with no match inside (4 more component tests)
- [x] Arranging the sidebar, 0.8.1: `settings.sidebar` (order, hidden, showGroups, showCounts) and `arrangeSections`, which keeps a section nobody arranged in its default place and never hides the one you are looking at (6 unit + 1 component test). Settings -> Appearance
- [~] Command line and MCP, 0.8.5: Install it (npm, `--allow-scripts` for the one package; winget for Node.js on Windows), add/remove MCP servers through each tool's own command, Add GitPilot. Command shapes, both installs and the run check were run against the real tools on Linux in throwaway homes/prefixes; unit + component tested; the Rust suite passed on Windows CI for the release. **Not used on a real Windows machine; not clicked through in the app**
- [~] GitPilot as an MCP server, 0.8.5: `gitpilot mcp` (`mcp.rs`), six read-only tools over stdio. 4 unit + 4 integration tests on a real registry and repository; the built binary registered with the real Claude Code and reported Connected by `claude mcp list`. OpenCode 2.2.5's `mcp list` is broken, so its side was checked only as far as `opencode debug config` reading the entry
- [~] Token burner, say what to do, 0.8.8: `features/burner` + `token_burner.rs`. 35 frontend tests, 8 Rust tests; run in the real app on Windows (local instructions, live Claude Code plan, pause, Escape twice, fun-mode dialog, a push to a local bare remote). **Voice typing not tried with a real voice; not run on Linux**
- [x] Merge and rebase preview, 0.8.9: `git/preview.rs` (`integrate_preview`): incoming or replayed commits, fast-forward, files changed, likely conflicts from `git merge-tree --write-tree` (Git 2.38+; `None` on older Git, said so in the UI), and uncommitted changes Git would refuse to work over. `IntegratePreviewPanel` in Branches' Merge and Rebase questions; the button stays off when the preview says Git would refuse or there is nothing to do. 4 integration + 2 unit tests, 9 component tests. Run in the real interface against the real git layer on a demo repository (session 24)
- [x] Undo the last operation, 0.8.9: `git/undo.rs`. Pull, merge, rebase and cherry-pick save a backup first (`undo_mark`) and return an `UndoPoint` when the branch moved (`undo_finish`; an unmoved branch drops the backup); reset reuses `reset_to`'s own backup (`reset_undoable`). `undo_operation` (confirmed) refuses unless the branch is still where the operation left it, backs the current state up, then `reset --keep` (soft/mixed for those resets) and re-applies a hard reset's saved uncommitted work. Undo button on the success toast (always shown), `UndoDialog` confirms. 9 integration + 1 unit test, 6 component tests. Merge → Undo and hard reset → Undo run in the real interface against the real git layer (session 24). **Not clicked through in the installed desktop app; pull's Undo not run against a real remote**
- [~] Back up settings, 0.9.0: `diagnostics.rs` (`export_text`, `import_text`), `settings_export` (to Downloads, else home; the backend picks the path, so no save-dialog capability) and `settings_import`. Paired devices, program paths and the last repository stay behind; import keeps this computer's own. 5 unit tests, 3 component tests. **Not run in the app**
- [~] Copy diagnostics, 0.9.0: `diagnostics_report` (versions, install kind, OS via `sysinfo::System::long_os_version`, desktop session, settings summary, the last 20 errors the window showed from `lib/recentErrors.ts`), scrubbed by `redact_text` and the home folder. Settings → About and the command palette. 3 unit tests, 1 component test, 2 for the error log. **Not run in the app**
- [x] User guide, 0.9.0: `docs/USER_GUIDE.md`, linked from Settings → About, the command palette and the README
- [~] Documentation and release preparation (README, CLAUDE.md, INSTALL.md, CHANGELOG, this file; CI builds installers and releases on tags; update packages are signed, installers are not — no code-signing certificate)

## Work log

### Session 25 — 2026-12-28 (0.9.0, branch `release/0.9.0`)

- Reviewed PR #35 on request. Found and fixed (pushed to the PR as `df8278a`): the merge preview judged
  fast-forward from commit counts alone, but `git merge` follows `merge.ff` and `branch.<name>.mergeOptions`. With
  `merge.ff=false` it promised a fast-forward and let staged files through, and Git refused; with `merge.ff=only` it
  offered a merge commit Git refuses. Both checked with plain git. `ff_policy`, new `ffOnlyRefused`; 2 integration,
  1 unit, 2 component tests. Undo's wrong-branch message no longer names HEAD as a branch.
- 0.9.0's own items: Back up settings, Copy diagnostics, the user guide (above). Version 0.9.0; CHANGELOG section
  written, date left for the release. README brought up to date (it still said v0.6.0 and listed the removed Graph).
- Bug pass over the newer code; fixed:
  - `settings_save` took the window's whole copy of `remote`. That copy goes stale as remote control writes its own
    state, so changing any setting could bring back a phone that had unpaired itself, or take back an "Always allow".
    `Settings::keep_backend_owned` keeps `remote` and `last_repo_id` from the backend (the frontend never edits
    `remote` through a save; it has its own commands). 1 unit test.
  - `updates::newer_than` treated two pre-releases of one version as equal, so `0.8.6-1` was never offered `0.8.6-2`,
    and treated `+build` as a pre-release. Now a semver ordering (`compare_versions`), also used by `newest_of`'s
    `max_by`, which needed a consistent ordering. 7 more assertions.
  - `file_open_default` followed symlinks: a cloned repository's `notes.pdf` could be a link to anything, and the
    system opener may pick an app from the target. Links and paths resolving outside the repository are refused.
- Second, deeper bug pass (user asked for more complex bugs), each reproduced against real repositories first:
  - `diff::patch_for_lines`: an unselected deletion carrying "\ No newline at end of file" became context with the
    marker still attached, mid-hunk, and `git apply` joined it to the next line. Staging `b` from `x⏎a` → `x⏎a⏎b⏎c`
    staged `x⏎ab⏎`; discarding the restored line wrote `x⏎aa⏎b⏎c` into the working file. `without_stray_markers`
    splits such a line into -/+ and keeps the marker only on the true last line of its side.
  - Hunks were identified by their `@@` text alone, so a hunk rewritten in place after it was shown (same header)
    was staged/discarded with content nobody saw. `Hunk.fingerprint` (FNV-1a of the raw hunk, set in `file_diff`);
    `hunk_apply`, `lines_apply` and `discard_partial` take it and refuse a mismatch (`*_checked` Repo methods; the old
    names wrap them without a check). `tests/partial_edges.rs`, 4 tests.
  - `pulls::update_and_switch` moved a PR branch with update-ref while it was checked out in another worktree,
    leaving that worktree's files behind; now refused, naming the worktree (`worktree_with`). Added to
    `pull_requests_are_checked_out_without_losing_local_commits`.
  - Rebase preview: untracked files that `other` brings in now block (Git refuses). 1 integration test.
  - Known, not fixed: a file name that isn't valid UTF-8 shows in Changes but can't be staged (paths cross IPC as
    strings, decoded lossily). Lock-less config writes (`identity_set`, `signing_*`) and `backup_delete` are
    user-driven and low-risk.
  - Read and found sound: Undo's call sites and locking, the phone dispatcher (path validation, confirmed push,
    sensitive files), `gitpilot mcp`'s file checks, `rel_path` on Windows.

### Session 24b — 2026-12-25 (fixes after 0.8.9, branch `fix/undo-preview`)

- User asked whether 0.8.9 had any issues; a read of the new code found two, both confirmed and fixed with a
  regression test each (`tests/undo_preview.rs`, now 15):
  - The merge preview let a staged change in a file the merge doesn't touch through. Git refuses a merge that makes a
    merge commit with anything staged (checked with plain git), so the preview said "No conflicts expected" and the
    merge then failed. `blocked_by` now lists every staged file unless the merge is a fast-forward.
  - Undo compared only the commit: on another branch at the same commit it would have moved that branch.
    `undo_operation` now takes the point's branch and refuses on any other, and refuses an empty HEAD.
- Checks: Rust 413 unit + 101 integration, vitest 365, typecheck, lint, fmt, clippy.

### Session 24 — 2026-12-25 (0.8.9, released as `v0.8.9`)

- User: "start doing the 0.8.9, test it and finish it with release notes and images". No 0.8.9 plan existed; asked,
  and the user picked two items from plan.md → 0.8.5 "Safety and understanding": preview before merge or rebase, and
  undo the last operation.
- Backend: `git/preview.rs`, `git/undo.rs`; `branch_merge`, `branch_rebase`, `commit_cherry_pick`, `sync_pull` and
  `branch_reset` now return `Option<UndoPoint>`; new commands `integrate_preview` and `undo_operation` (needs
  `confirmed`). The remote-control pull (`remote/dispatch.rs`) is unchanged: no Undo from the phone.
- Frontend: `IntegratePreviewPanel` + `previewBlocks` in Branches; `features/undo` (`undoStore`, `useOfferUndo`,
  `UndoDialog`, mounted once in `App`); `useIntegrate`, `usePull` and `ResetDialog` offer Undo. `ConfirmDialog` gained
  `confirmDisabled` and `width`.
- **Run in the real interface**: the Vite frontend in Playwright's cached Chromium, `invoke()` answered by the real
  Rust git layer through a throwaway HTTP bridge (`src-tauri/examples/bridge.rs`, deleted afterwards) on a demo
  repository. Merge preview with a conflict, a clean merge, Undo (main back at its old commit, both backups in
  Recover), a rebase refused for uncommitted work (button off), and a hard reset with an uncommitted edit undone (commit
  and edit both back). The run found one bug: the undo question counted the merge commit among "the commits the merge
  brought in" (fixed with `--no-merges`, regression test added). Pictures in `docs/media/0.8.9/`.
- Release notes now carry pictures from `CHANGELOG.md` itself: `plainNotes` (latest.json) and `parseNotes` (in-app)
  drop lines that are only an `<img>` or `![]()`, and a plain heading keeps its first bullet right under it.
- Checks: Rust 413 unit + 99 integration (13 new in `tests/undo_preview.rs`), vitest 365 (16 new), typecheck, lint,
  fmt, clippy, `npm run build`. Flaky under load: with the machine busy (load average ~10 on 12 cores), one of
  `TokenBurner.test.tsx`'s flights sometimes passes its 12 s wait (a different test each time; 0.7–1.8 s alone, same
  timings on `main`). Three of five full runs passed, the last two in a row.
- Not done: the installed desktop app clicked through; pull's Undo against a real remote (unit-level only: the same
  `undo_finish` path as merge).
- **Released.** PR #34 merged (`1fc1379`), tag `v0.8.9`, `build-installers.yml` run 51733404792 passed every job and
  published five installers and `latest.json` (seven platforms). The release body came from `CHANGELOG.md` with its four
  pictures, and `latest.json`'s notes left them out.

### Session 23 — 2026-12-24 (0.8.8, branch `release/0.8.8`, committed, not pushed)

- User: a feature like ChatGPT's Skydive under Token burner, as 0.8.8; bug fixes; tests; try it on `D:\test`; a
  video and screenshots; no co-author lines in commits.
- The bar was first called Skydive; the user asked for it to be named Token burner. See the key decision in CLAUDE.md. `read.ts` (local rules), `pilot.ts` (one step at a time),
  `TokenBurner.tsx` (bar, pointer in a popover so it shows above dialogs, review card).
- Fixed: the toolbar's switch-with-changes dialog lived in the menu that unmounted, so nothing happened;
  `useLiveWatch` let a look in flight land after a repository switch, reset or resume (`round`); a change undone and
  made again wasn't counted; `ago`, `compact` and `modelLabel` edge cases; a race in `RemotePane.test.tsx`. The
  toolbar and `useLiveWatch` tests were seen failing without their fixes.
- **Run for real on Windows**: a debug build under its own identifier, driven over WebView2's debugging port.
  `D:\test` was used for the video (`docs/media/token-burner/`); it keeps a local, unpushed `token-burner-demo` branch.
  A real push went to a bare clone in a temporary folder only.
- Checks: vitest 349, `cargo test` 488 (6 ignored), clippy, fmt, typecheck, lint and the frontend build all pass.
- Not done: voice with a real voice, Linux, installers. AI plans only tried with Claude Code (Haiku).

### Session 22 — 2026-12-18 (0.8.7, branch `release/0.8.7`, released as `v0.8.7`)

- User: start 0.8.7 — more fun-mode animations and a better token burner; GIFs of the animations in Downloads; the
  burner must show which model is writing, e.g. two Claude subagents, tested in the `test` repo with a video. The
  first branch scene (a growing tree) "looked weird"; replaced by a car taking a highway exit, at the user's request.
- Fun mode (`FunGate.tsx`): `branch` (exit road paved behind the car, `exitAt`/`exitAngle`/`carAlong`), `tag`
  (`flagPath`), `stash` (`stashAt`, ramp then shelf), `isMilestone` + `Fireworks`, `NOUN` per kind. Gated in
  NewBranchDialog, TagDialog and StashFilesDialog; each passes its own async action to `gate`, so the form closes
  on success and keeps its error on failure while the scene plays on top.
- Token burner: `burner.ts` (`BurnEvent`, `burnRate`, `burnSeries`, `tallyByAgent`, `flameLevel`, `compact`,
  `modelLabel`); `useLiveWatch` (events, pause with a silent re-baseline on resume, reset, writers re-read whenever a
  change is seen, `whoFor`); `LivePanel` (sparkline, flame levels via `gp-flicker`, agent/session/subagent chips,
  Activity).
- `claude_sessions.rs` (new) + `agent_writers` command: `~/.claude/projects/<key>/<session>.jsonl` and
  `<session>/subagents/agent-<id>.jsonl` + `.meta.json` (key = path with non-alphanumerics as `-`;
  `$CLAUDE_CONFIG_DIR` honoured). Last 768 KiB of transcripts changed in the last 15 min; Write/Edit/MultiEdit/
  NotebookEdit `file_path` inside the repo, last `message.model` (not `<synthetic>`). Only model, description, type
  and relative paths cross IPC (unit test checks no prompt/content leaks).
- **Run for real** (Linux, CachyOS/KDE Wayland): a headless `claude -p` in `/home/kvk/test` started two subagents
  (Haiku, Sonnet), each writing three files one at a time. The debug build, run in a nested headless KWin with a
  rootful Xwayland (isolated XDG dirs, a copy of the user's settings), showed both subagents with their models and
  credited every file correctly; recorded with ffmpeg x11grab (`~/Downloads/gitpilot-0.8.7-token-burner-subagents.mp4`).
  Fun-mode GIFs rendered from the real component in headless Chromium on a fake clock
  (`~/Downloads/gitpilot-0.8.7-fun-mode/`).
- User: the playback stopped halfway through a file and jumped between files. Cause: `LiveLines` only showed while
  the file was hot (4 s) and never scrolled; following picked the latest change. Fix: `explorer/playback.ts`
  (`enqueue`/`advance`/`speedFor`) plays one file at a time to its end (`onDone` after a hold), queued files show
  "next", the code pane (`[data-live-scroll]`, not the page) follows the caret. Re-run for real and re-recorded.
- This machine had no Rust; rustup was installed to `~/.cargo` (not on PATH: use `export PATH=$HOME/.cargo/bin:$PATH`).
- User: couldn't scroll, and the cursor left the window's edge. Cause: the grid row was sized to the code's height
  (`auto` track), so the "scrolling" pane was as tall as the file and the panel overflowed the window. Fix:
  `grid-rows-[minmax(0,1fr)]`, `min-h-0` down the chain, the agent chips capped with their own scroll; scrolling by
  hand (wheel, scrollbar, keys) stops following until Follow the cursor or the next file. Late transcript lines:
  `reattribute` moves "You" events to the writer whose record names the file within 30 s, and a re-read 1.5 s after
  an uncredited change. All verified in the real app (nested KWin, synthetic wheel/clicks) and re-recorded.
- Released as a full `v0.8.7` at the user's request (not a pre-release).
- Not done: fun scenes not clicked in the real app (only rendered in Chromium), nothing run on Windows.


### Session 21 — 2026-12-17 (0.8.6 toward a full release, branch `release/0.8.6`, not committed)

- User: make 0.8.6 a full release with an improved token burner (live per-file view), direct Linux installs without
  Node.js, and the pasted MCP-installer brief (preset cards, named inputs, several tools at once, collapsed plan,
  remote servers and env vars, JSONC, OpenCode package check). Mid-session: Files should show what changed, PDFs
  should open in a PDF viewer, and Antigravity doesn't open the project.
- **Checked against the real tools in a throwaway home** (Windows, 2026-12-17): OpenCode 2.5.0 `mcp add --help` lists
  `--url`, `--header key=value`, `--env key=value` (repeatable; written as `environment` / `headers` under
  `mcp.servers`); Claude Code 2.1.325 `mcp add-json` takes `{"type":"stdio",…,"env":{}}` and
  `{"type":"http","url",…,"headers":{}}`. `@opencode/cli` is right: opencode.ai's own update API names it
  (`opencode-ai` is 1.x).
- `extend.rs`: `NewMcpServer { name, transport: McpTransport::{Stdio, Remote}, secrets }`, `KeyValue`, `check_url`
  (https, http only to localhost, no credentials in the URL), `check_pairs`, `check_server`, `mask` (also the
  JSON-escaped form), `InstallReport::masked`, `missing_flags` (OpenCode's `--help` is asked before a flag it may
  lack is used), `strip_jsonc` / `read_config`, both OpenCode file names, `InstallMethod` + `default_method`, tools
  found through `claude_code::locate` / `opencode::locate` (their known install folders).
- `native.rs` (new): direct installs on Linux, following the official scripts step for step without a shell. Pure
  parsers tested; **the OpenCode path was run against the real servers** (opt-in test: 127 MB download, SHA-512 matched,
  `package/bin/opencode` extracted; a wrong checksum deletes the file). Claude Code's `<binary> install` with no
  terminal could not be run here (WSL has no Rust; running it by hand in WSL was refused by the session's auto mode).
- Frontend: `AddServer.tsx` (cards, `mcpPresets.ts` with `{key}` inputs, folder picker, tool checkboxes, one result
  per tool, Show commands), `installParts.tsx` (shared Plan/Done/NextStep/WhatRan), Setup says "No Node.js needed" and
  offers Install with npm instead.
- Token burner: `burner.ts` + `TokenBurner.tsx` — file list with states and +/− counts, the current file as a typed
  diff; Watch live polls status every 2 s (and on `revision`), marks files whose diff changed and the fresh lines.
- Files: `explorer/changes.ts` — per-folder counts, Changed view built from status (deleted files included).
- Documents: `file_open_default` (opener plugin's Rust API, `editors::DOCUMENT_EXTENSIONS` only, never executables);
  `useExternalTools().openFile` routes documents there from Files, Changes and History.
- **Antigravity:** this machine has Antigravity 2.38 at `%LOCALAPPDATA%\Programs\Antigravity` — Google's agent hub
  (`resources/app.asar`, deep links and `--ssh-host` only; it ignores a folder argument). Its installer puts the IDE at
  `Programs\Antigravity IDE\Antigravity IDE.exe` / `~/.local/share/antigravity-ide` (read from the hub's
  `dist/ideInstall/constants.js`). `editors::is_agent_hub` skips the hub; the IDE paths come first; a clear error when
  only the hub exists. The Linux binary name inside `~/.local/share/antigravity-ide` is a guess (four candidates).
- Verified: cargo fmt, clippy `-D warnings`, 385 Rust unit + 83 integration, typecheck, lint, 284 frontend tests,
  `npm run build`. **Nothing clicked through in the running app.**
- Committed as `06333cc`. Screenshots of every change sent to the user (real frontend, stand-in backend).
- User: show which agent is writing, in Files rather than a pop-up, line by line like several people in a shared
  sheet; simulate it with OpenCode. `agents.rs` (new, `sysinfo` 0.36): coding-agent processes whose cwd is in the
  repository, by program name or (node/python) the package on the command line; one per agent and folder; only
  names, pids, start times and the folder leave it. `agents_running` command. **Run for real:** found this very
  Claude Code session (Windows), and two real `opencode run` sessions (root and `src/`) in a scratch repository.
  Frontend: `TokenBurner` dialog deleted; `useLiveWatch` (status + diffs every 2 s, agents every 5 s),
  `LivePanel` (Live / Replay, `AgentBar` avatars, `LiveLines` typing new lines under a named cursor), Files gets the
  Live tab and avatars on rows being written; `burnTokens(setSection)` opens it. The OpenCode run caught a bug: a
  file's *first* change after watching began threw (`before.lines` of undefined) and showed nothing — fixed, tested.
- Screenshots of the OpenCode run were taken with the real frontend fed by a scratch bridge: the demo repository's
  real `git status`/`git diff` and GitPilot's real detector (its test binary). Not the desktop app itself.
- User: push it and release 0.8.6. Merged `origin/main` (the CHANGELOG release-notes CI), version 0.8.6 everywhere,
  CHANGELOG section dated with the 0.8.6-1 items folded in. Checks re-run on the merged branch: all pass.
- **Next:** run the app (Linux): Set it up for me on a machine without Node for both tools; add the GitHub card and a
  custom remote server to both tools; Watch live while Claude Code edits; Files → Changed; open a PDF; Antigravity IDE
  opening a repository. Then bump to 0.8.6, tag, release.

### Session 20 — 2026-12-10 (0.8.6 planned)

- User: test the installed GitPilot MCP. Called all six tools from Claude Code against the registered repositories,
  then the refusal paths. Findings in Known issues #24.
- User: document it under 0.8.6, together with simplifying the MCP installer and making it beginner friendly.
  plan.md → 0.8.6 written; no code changed.
- User: start fixing. `agent_for` reads the author whole and the message only through `is_credit_line`
  (regression test: GitPilot's own 0.8.5 release message, plus subjects naming Copilot, Antigravity, Windsurf,
  ChatGPT, OpenHands); new `AttributionGap::NotFound` for a path in neither index, `HEAD` nor disk (UI: "No such
  file"); `mcp.rs::file_arg` gives `file_diff`, `file_timeline` and `file_credits` one path rule.
- User: release it as a pre-release and keep fixing. Version `0.8.6-1` — numeric, because the MSI takes only a
  numeric pre-release part. `build-installers.yml` now publishes a tag containing `-` as a GitHub pre-release and
  rewrites the Arch `pkgver` to `0.8.6_1` (hyphen not allowed) while keeping the `.deb` file name.
- Verified: cargo fmt, clippy `-D warnings`, 361 Rust unit + 90 integration, typecheck, lint, 252 frontend tests.
- **Pre-release published.** `v0.8.6-1` run 48495703192: all four jobs passed, the release is marked pre-release
  with `.msi`/`.exe`/`.deb`/AppImage/`gitpilot-bin-0.8.6_1-1-x86_64.pkg.tar.zst`/`latest.json`, and
  `releases/latest` still answers `v0.8.5`. So a numeric pre-release builds on MSI and NSIS, and the `pkgver`
  rewrite works.
- **Installer page, first half** (plan.md → 0.8.6 says which half): `Setup` stepper per tool in `ExtendPane.tsx`,
  `extend::check_self` (spawns `self_command() mcp`, sends `initialize` + `list_repositories`, `read_check` counts
  the answer), `extend::node_hint_for` (os-release `ID`/`ID_LIKE` → install command; unknown distributions get
  none rather than a guess), tip id `mcp`. The self-check's exact messages were piped into the built binary:
  9 repositories. **Not clicked through in the running app.**
- User: finish the installer list. `InstallReport.advice` (`extend::advice_for`, matched on the output's words,
  nothing when unrecognised) shown as "What to do" outside the fold; install phases over a `Channel<String>`;
  `COMMON_SERVERS` in `ExtendPane.tsx` (names checked with `npm view` on 2026-12-10) and per-argument fields, which
  also closes the whitespace-split note in Known issues #22; `extend_open_config` through the opener plugin's Rust
  API (not capability-scoped; the path comes from `CodingTool::config_path`, never the frontend).
- PR #28 merged into main (`c590dd6`).
- User: the release has no notes. `v0.8.6-1` was published with an empty body (notes have always been put on by
  hand). Set its body from the new `scripts/release-notes.mjs`; the release job now publishes that file
  (`body_path`) and the Linux job refuses a tag with no `CHANGELOG.md` section before building.
- **Next:** click the whole page through in the running app (Linux), then on Windows; then cut `v0.8.6-2` or 0.8.6
  (rename "Unreleased (0.8.6)" in CHANGELOG.md to the version first, or the release stops at the notes check).

### Session 19 — 2026-12-09 (v0.8.5, branch `release/0.8.5`)

- User: start 0.8.5, don't mess it up, no co-author or contributor lines.
- **Read before flipping.** "Add GitPilot" registered `<gitpilot> mcp`, and the binary had no `mcp` mode: it would
  have opened the app window inside the agent. Asked the user; they chose to build the server in 0.8.5.
- **Every assumption run against the real tools**, in a throwaway `HOME` (and `XDG_*`) so the user's own config was
  never touched: `claude mcp add-json … --scope user` and `claude mcp remove … --scope user` work as written;
  `opencode mcp add NAME --global -- cmd args` works but silently overwrites; `opencode mcp remove` does not exist;
  `@opencode/cli` is the current OpenCode (2.x; `opencode-ai` is the stale 1.x, same maintainer).
- **npm 12 skips install scripts on `install -g`.** GitPilot's exact command left a `claude` that only printed
  "native binary not installed", and OpenCode the same — and the run check passed anyway, because it only looked for
  the file and `version_of` ignored the exit code. Fixed all three; both installs then verified in a throwaway
  prefix (`2.1.337 (Claude Code)`, `opencode v2.5.0`); npm 10 and 11 accept the flag.
- **The user's own OpenCode config** keeps its servers flat under `mcp` (1.x layout), so the page would have listed
  none of them and the duplicate check would have missed them. `servers_in` reads both layouts.
- **`gitpilot mcp`** (`mcp.rs`): checked the 2026-07-28 MCP revision first — its clients probe `server/discover` and
  fall back to `initialize`, so the 2025-era handshake serves both. Verified with the built binary over a pipe and
  with the real Claude Code (`claude mcp list` → Connected).
- The `INSTALLING` gate was removed rather than set to true (no dead branches); `ExtendStatus` lost `installing` and
  `arrivesIn`, `ToolStatus` gained `canRemove`.
- Environment: `node_modules` and `target/` were absent (fresh checkout state); `npm ci` and `cargo fetch` were
  needed, and rustfmt was installed with rustup.
- Verified: cargo fmt, clippy `-D warnings`, 360 Rust unit + 86 integration (4 new in `tests/mcp_server.rs`), typecheck,
  lint, 252 frontend tests, `npm run build`.
- **Released.** PR #27 merged (`a7c32bb`); release pictures (`docs/media/0.8.5/`: the page, an install's steps, Add
  GitPilot) rendered from the real app against a stand-in backend in the cached Playwright Chromium over CDP at 1.25×,
  harness in the session scratchpad and not committed (`df01dac`); tag `v0.8.5`; `build-installers.yml` run
  48349173147 passed every job — **including the Rust tests on the Windows runner**, `tests/mcp_server.rs` among them —
  and published five installers and `latest.json` (all seven platform keys). Notes with pictures put on the release by
  hand, as before. Website's GitPilot page for 0.8.5 ("New in 0.8.5" gallery, the superseded 0.8.1 groundwork shot
  removed, cached release JSON) is committed as `1ec9903` in a clone at `~/OLIT.github.io` and **not pushed**: the
  `kashish1809` account has read-only access to `vinayakkam/OLIT.github.io`, so the owner pushes it.

### Session 18 — 2026-12-08 (v0.8.2)

- Released 0.8.1 (merged PR #23, tagged, installers built, notes with pictures, the website's
  GitPilot page rebuilt around them), then installed it on the user's own machine and opened it.
- **Graph removed.** Looked at the real tree in the running app over the WebView2 debugger: on a
  216-commit repository it was a trunk off the top of the window with horizontal spars. Rebuilt the
  layout twice (limbs reaching for the light inside their own wedge; branches packed outward from
  the trunk's slice so an angle at depth 200 stops being half a page; recent history given more room
  than old), then added procedural twigs and leaves, then — at the user's word — dropped the tree for
  a fitted linear graph, then a horizontal one. The user asked for the feature to go, so it went:
  the view, `src/lib/tree.ts`, both test files, the sidebar entry, the `Section` member and the tree
  tokens. `src/lib/graph.ts` stays; History still draws its lanes.
- **Command line and MCP, reframed.** The page was about installing GitPilot's own `gitpilot`
  launcher; what the user meant was GitPilot installing *their* tools and MCP servers. `extend.rs`
  now reports Claude Code and OpenCode (found, version, npm command, docs), reads each tool's own
  config to list the MCP servers it has, marks GitPilot's own entry, and turns a server the user
  types into the exact command 0.8.5 would run through that tool's `mcp add`. Still read-only, and a
  test keeps it that way. 12 unit tests, 5 component tests (axe clean).
- **Pre-releases.** `settings.prereleaseUpdates`, `updates::newer_than` / `newest_of` (4 unit tests),
  an `update_newest` command, a switch in Settings → Updates, a sidebar offer that can be turned down
  like any other, and Earlier versions renamed Other versions — it goes up as well as back now.
- Verified: typecheck, lint, 245 frontend tests, 344 Rust unit tests + 72 integration, fmt, clippy.

### Session 18b — 2026-12-08 (v0.8.3, and 0.8.5's feature merged switched off)

- The user asked for the installing to be the feature, not the framework. `extend.rs` gained the doing half:
  `install` (npm, with winget bringing Node.js first on Windows), `mcp_add` / `mcp_remove` through each tool's own
  command, and `register_self` for GitPilot's own server. Everything returns `InstallReport`s — what ran, whether it
  worked, the end of the output — so a half-finished install says which half.
- The lesson that shaped it: after installing Node, this process's PATH is from before the install, so npm is looked
  for where an installer puts it (`npm_known`), and a freshly installed tool likewise (`tool_known`). The install then
  runs the tool itself to prove it is there, because npm saying it worked is not the same thing.
- Settings → Command line and MCP became a page with buttons: Install it, Add GitPilot, Add a server, and a bin per
  server. The plan is still shown before anything runs, and the command afterwards.
- 7 new Rust unit tests, 10 component tests (axe clean). Verified: typecheck, lint, 250 frontend tests, 351 Rust unit
  + 72 integration, fmt, clippy.

### Session 17 — 2026-12-08 (v0.8.1)
- User: start fresh on Graph ("pure trash"), fix the Files bug where some files error under Who
  wrote it, add an AI attribution remover, let the sidebar be customized in Appearance, make the
  commit-by-commit view of a file and the explorer better to use, and lay down the framework for
  a terminal CLI and an MCP installer that 0.8.5 will implement. No co-author lines.
- Asked the user what Graph should be, given it had already been redone twice. Answer: organic and
  beautiful, like a real tree with branches, and clicking a node shows its information.
- **Why the old tree lay down.** It gave each child a slice of the parent's wedge in order, so the
  heaviest child's slice was off-centre by a fraction of the wedge, every time. All the shifts went
  the same way and the trunk drifted across the page. The fix is one rule: the child carrying the
  most work keeps the *middle* of the wedge and the others are packed outwards from it. Then a
  parent and the commit it grew into share an angle, which is what makes a straight limb straight.
- **Three more things the drawing needed**, each found by rendering the real component to an SVG and
  looking at it rather than by reasoning about it. A branch's swing has to be capped in pixels, not
  degrees, or at a large radius it is flung out on an arc longer than the trunk. A limb has to ease
  towards its wedge over several commits, or it leaves sideways and then runs dead parallel: an
  aerial. And a quiet commit has to be a short step while a branch, a merge or a name gets a full
  one, or ninety commits of ordinary work make a four-thousand-pixel flagpole with twigs on it.
- Repeated session 16's own mistake on the way: the throwaway harness padded names to 40 characters
  for hashes, so `t1` and `t10` collided and the drawing collapsed. Same trap, same symptom.
- **Who wrote it** now classifies the file before blaming it (`attribution_gap`). Six ordinary kinds
  of file -- never committed, binary, submodule, empty, tracked but not on disk, and any file at all
  before the first commit -- used to arrive as `fatal:` in a red box.
- **Remove agent credits** is built on `rebase_interactive` rather than beside it, so it inherits the
  backup ref, the clean-tree requirement, the merge refusal and the pushed confirmation. `Signed-off-by`
  is never touched: it is a statement of responsibility, not a credit.
- **`extend.rs`** is the 0.8.5 framework, and it only reads. The risk in both halves is not the
  writing but the guessing -- a launcher in a directory that is not on PATH does nothing, and an MCP
  entry in the wrong file is worse than none -- so the detection is the part worth having, and
  showing, first. Every step 0.8.5 performs is a `PlanStep` already on screen today.
- After the first look: the user said Graph still looked bad and the explorer was too busy, and
  found a real bug -- one person who has committed under two names was counted as two people.
  Graph's limbs became tapering wood drawn through each limb as one shape (strokes of one width
  are what made it look like bent wire), it opens fitted to the window, and both spacing and wood
  grow with the size of the history so a big repository reads at the zoom that fits it. The WIP
  tag stays on until the user says otherwise. The explorer lost the per-row editor button, the
  size against every name and the footer count.
- Release pictures: the real app rendered against a stand-in backend and shot in headless Chrome
  at 800x560 (`docs/media/0.8.1/`). The harness is throwaway and not committed, as in session 16.
- Checks: 334 Rust unit + 72 integration (2 ignored), 262 frontend over 55 files, typecheck, lint,
  fmt, clippy -- all passing. Not opened in the running app (Known issues #20).

### Session 16b — 2026-12-08 (v0.8.0 again, branch `fix/0.8.0-polish`)
- The user looked at the first 0.8.0 and sent it back: the release on GitHub held nothing but
  generated notes, Files and Graph looked bad, Graph was "the same as history", the editor
  dropdown missed editors that are installed, and remote control needed per-device permissions
  because its whole point is not being at the desk. The v0.8.0 tag and release were deleted and
  the work redone before re-releasing.
- **Graph**, twice. First the lanes were turned on their side (time left to right); the user said
  it was still a list. So `src/lib/tree.ts`: the first-parent DAG laid out as a real tree, each
  commit sharing out the angle it has by subtree weight, thickness from weight, merges drawn as
  the limb curving back in. Not a lane chart in any direction.
- **Per-device switches** (`RemoteAllow` seven fields, `Need` seven variants). Off-and-cannot-ask
  refuses immediately rather than waiting 30 s for a dialog nobody is there to answer.
- **Editors**: Windows locations may carry one `*` segment, which is what it takes to find
  JetBrains Toolbox and versioned install folders; twelve more editors recognised.
- **Attribution** (`git/attribution.rs`): blame, then one `git log --no-walk` for the commits
  still visible in the file, then agent trailers/bot addresses/product names.
- **Earlier versions** in Updates, **file-format icons**, **token burner mode**.
- Found on the way: the screenshot harness was generating colliding commit hashes, which is what
  made the first tree drawing look collapsed; and three fake-clock tests in the phone app could
  flake under load because sealing is real crypto.
- Checks: 313 Rust unit + 69 integration, 242 frontend over 55 files, typecheck, lint, fmt, clippy.

### Session 16 — 2026-12-07 (v0.8.0, branch `release/0.8.0`)
- User: test the remote control feature, allow controlling from another computer, protect and secure
  it, a full file explorer that can open files in the IDE, Antigravity support, a file change tracker
  showing each file's evolution across commits, and a repository visualization of every commit.
  Pictures in the release and on the website. Later: the old 0.8.0 roadmap becomes a single 0.8.5;
  no co-author lines; the release branch lives in the same worktree as the others.
- Design decisions taken with the user: a native Remote computers pane rather than the phone app in
  a window, and "confirm the risky ones" rather than confirming everything or nothing.
- **Testing remote control** (`tests/remote_control.rs`, 30 tests): the sealed path is now exercised
  end to end. `service::handle_sealed` was split out of `handle_envelope` so a test can supply the
  key instead of touching anyone's keychain, which is what made Known issues #15's cases testable:
  a wrong clock, a replay, several devices, re-pairing after Remove.
- **Hardening**: `remote/guard.rs` (rate limit + kept answers) and `remote/approval.rs` (the question
  on the computer). Permissions are chosen while the pairing code is on screen, so a device meant to
  run unattended can be set up that way on purpose; nobody at the computer means no after 30 s.
  Activity log in SQLite, recording only the command name, the repository name and the outcome.
  A real reliability hole closed on the way: a lost reply left the phone unable to tell whether its
  commit had happened, and tapping again would have made a second one.
- **Between computers**: `remote/control.rs` plus `ComputersView`. A stub relay with two mailboxes
  keyed by secret (`tests/remote_between_computers.rs`) proves nothing readable crosses it.
- **Files + the timeline**: `git/tree.rs`, `git/timeline.rs`, `commands::changes::tree_list`,
  `commands::history::file_timeline`, `features/explorer/`. Found while building it: git's `--follow`
  ignores `--skip`, so the timeline grows its limit instead of paging.
- **Graph**: `features/graph/GraphView.tsx`, reusing `lib/graph.ts` so the two graphs agree.
- `AppState` holds an injected notifier closure rather than an `AppHandle`: naming a Tauri type in
  `AppState` pulled the webview runtime into the integration-test binary, which then failed to start
  on Windows with `STATUS_ENTRYPOINT_NOT_FOUND`.
- `vite.config.ts` now collects only `src/**` and `remote/src/**`: a git worktree under `.claude/`
  is a second copy of every test file, and all of them were being run twice.
- Checks: 294 Rust unit + 67 integration (3 opt-in ignored), 222 frontend over 52 files, typecheck,
  lint, fmt, clippy — all passing.

### Session 15 — 2026-11-16/17 (v0.7.0, branch `release/0.7.0`)
- User: build 0.7.0. The gist design in `docs/REMOTE_CONTROL.md` was dead (no GitHub token anywhere);
  `PLAN-0.7.0.md` held the agreed design: a relay the user owns, QR pairing, phone web app. No
  co-author lines. Later: refine the phone UI to the desktop's style and make it installable.
- **Relay** (`vinayakkam/my-discord-bot`, `remote_relay.py` + 24 tests): a Flask blueprint that
  routes sealed blobs between two mailboxes per channel, each side with its own secret. Flask and
  the standard library only, no DB, no disk, no long-poll; 64 KiB a message, 16 per mailbox, 2 MiB
  global, 256 channels, 5-minute messages, 1-hour channels, per-IP and per-channel rate limits,
  `REMOTE_RELAY_ENABLED=0`. Deployed by the user; verified live end to end with curl.
- **Desktop** (`src-tauri/src/remote/`): `crypto` (AES-256-GCM, routing fields as AAD, replay and
  clock checks), `relay` (client, 3 s/15 s polling, doubling backoff, secret scrubbed from errors),
  `dispatch` (nine commands onto `Repo`, per-repo lock, repo ids, sensitive files refused, push
  needs `confirmed`), `service` (pairing, listening loop, remove). `settings.remote` plus the
  keychain for each phone's key; five Tauri commands.
- **Settings → Remote control** with a hand-written QR encoder (`src/lib/qr.ts`), whose tests check
  the output with a real QR *decoder* (`jsqr`, dev dependency only).
- **Phone app** (`remote/` → `olittechnologies.co.in/remote/`): WebCrypto, desktop tokens and
  layout, installable (manifest, icons, service worker that never caches a relay reply).
  `npm run build:remote` and `scripts/publish-remote.mjs`, which copies but never pushes.
- **Cross-language crypto tests**: each side opens an envelope the other actually produced.
- Checks: 244 Rust unit + 41 integration, 192 frontend, typecheck, lint, clippy.
- **The user paired a real phone and used it** (2026-11-17). Fixed from that session: the repository
  list no longer claims there are none before the computer has answered.
- Also fixed here: switching repository asked the new one for the previous one's commit
  (`fatal: bad object …`) — `commitsRepo` gates the detail and diff effects, and the "HEAD moved"
  effect no longer fights the automatic selection when the status is cleared on open.

### Session 15d — 2026-11-18 (v0.7.3, branch `release/0.7.3`)
- User, after living with 0.7.2 on a phone: the repository list was slow and the app didn't look like
  a phone app. The computer resolved the git executable once per repository and asked each repository
  in turn; it now resolves git once and asks them all at once, and opening a repository asks for the
  status once rather than twice. Polling drops to about half a second for a short while after each
  command, which is when another tap is likeliest.
- The phone app was redesigned: icons instead of ASCII, repositories as cards with their branch and
  what is waiting, files grouped with Stage all / Unstage all, filenames above their folder, the
  commit box within thumb reach, and the last list shown immediately instead of a blank wait.

### Session 15c — 2026-11-17 (v0.7.2, branch `fix/0.7.2-remote`)
- User, from the live phone app: the working bar span for ever, repositories flashed and never
  appeared, and Forget on the phone left the pairing on the desktop.
- **Cause of the first two, one bug:** `refreshList` wrote the computer's name into `pairings` with
  `.map`, always a new array → new `pairing` → new `Relay` → the `[relay]` effect reset the screen and
  fetched again → wrote the name again. The Relay is now memoised on the key and device strings, and
  the name is only written when it changed. Taps during a background refresh queue instead of being
  discarded (one command at a time is still required: they share a mailbox).
- **Phone stopped reconnecting (reported while testing):** replay protection was a monotonic counter
  held by both ends (`seq_in`/`seq_out`, localStorage on the phone). Losing either one -- cleared site
  data, a reinstall, settings restored -- made every later message a "replay" for good. Replaced with
  `ReplayGuard`: remember the nonces seen inside the five-minute clock window, on both sides. Nothing
  needs to survive a restart, since an older message fails its timestamp anyway. `seq` is still sent,
  for ordering only.
- **The listening loop could leave `LISTENING` set** if it ever ended unexpectedly, so no later loop
  could start and remote control was dead until GitPilot restarted. Released by a drop guard now.
- **Unpair:** `Command::Unpair`, handled in `service::handle_envelope` rather than `dispatch`, since
  only it knows the sender -- a phone can unpair itself and nothing else. The answer is sealed before
  the key is destroyed, and the relay channel is left to expire so the phone still hears back.
- The phone fix needed no release and was published on its own.

### Session 15b — 2026-11-17 (v0.7.1, branch `release/0.7.1`)
- User, after using 0.7.0 on a real phone: several computers in one app instead of re-pairing; is the
  pairing permanent or does it die with the computer?; the phone UI looks plain and feels static; show
  a green dot when the computer is on. Release as 0.7.1, then shut the machine down.
- **The honest answer to the question:** it died. Channels live in the relay's memory with a one-hour
  idle timeout, so a computer off overnight — or any redeploy of the bot — left the phone unpaired.
- **Fix:** `PairingKey::derive` (HMAC-SHA256) gives the channel id, both secrets and the device id, so
  both ends can rebuild the channel from the key alone. The relay's `register` now accepts those
  values and re-claims idempotently, refusing a claim whose secrets don't match (403). The QR carries
  only `#k=<key>`. 0.7.0 pairings migrate themselves: the phone keeps its old device id and derives
  the rest.
- **Relay** (33 tests): claimable channels, and `presence` reporting how long ago the other side
  polled — one timestamp, no addresses. Deployed and checked live with curl.
- **Phone app:** a list of pairings with per-computer sequence counters, a computer switcher, Forget
  per computer, the green dot (`presence` every 8 s), skeleton rows, a quiet refresh every 20 s that
  pauses when the tab is hidden, and a roomier layout.
- `list` now answers `{computer, repos}`; `computer_name()` reads COMPUTERNAME/HOSTNAME//etc/hostname.
- Checks: 252 Rust unit + 41 integration, 195 frontend, fmt, clippy, typecheck, lint.

### Session 14 — 2026-11-14 (v0.6.1, branch `release/0.6.1`)
- User: fun mode looked lame; make it better and more interactive, with images/GIFs; the car should move slowly with turning tyres, the ball should really be thrown and the dog animate; failures should show (rope snaps, car rolls back and the person falls, same for fetch); GIFs of success and failure for every action. User allowed push, PR, merge and a release this session, with no co-author lines.
- Built: `--fun-*` tokens; FunGate rewritten (scene clock, Person/Dog/Ball/Burst/Dust/Bubble parts, heavy car at `CAR_SPEED`, `rollBack`, `fetchTimeline`); the gate now takes the operation as `action` and waits for it: resolving to `false` plays the failure. `fetch`, `push`, `commit` now resolve to success/failure.
- Checks: tsc, eslint, vitest (176 passed). Scenes driven with real pointer input in headless Chrome through CDP from a throwaway harness (not committed); GIFs in `docs/media/fun-mode/`. Rust unchanged (version only; no cargo on this Windows machine, Cargo.lock edited by hand).

### Session 13 — 2026-11-11/12 (v0.6.0, branch `release/0.6.0`, not pushed)
- Local `main` was 19 commits behind `origin/main` (0.5.1 merged as #6); fast-forwarded. The user wrote the roadmap to 1.0 (`plan.md`, committed) and asked for only its 0.6.0 items, then added a small UI overhaul (spacing, sidebar/toolbar, colours, pull request dialog) and fun mode to the same release.
- Built: `github_pr.rs` line comments, replies, `markPullRequestReadyForReview` (GraphQL; `github::graphql` is now `pub(crate)`), reviewers, labels, reviewer candidates (`/assignees`), `rerun_failed` (failed Actions runs on the head SHA); `PullDetail.nodeId/labels/requestedReviewers`, `PullComment.id/replyTo`. `DiffViewer` `onLineComment` + `composer` row + `DiffNote.extra`. `PickListDialog`, `suggestions.ts`. `useAutoFetch`: auth-failure notice once, `fetchNow`, `notifyDesktop` (`src/lib/desktopNotify.ts`). Settings `desktopNotifications`, `funMode`. Tokens retuned with `src/styles/tokens.test.ts`. Sidebar groups (`SECTIONS[].group`; shortcuts looked up by key). `src/features/fun/FunGate.tsx` + `useFunGate`.
- Visual checks: Vite with an injected `__TAURI_INTERNALS__` mock, screenshots with the cached Playwright Chromium (`chrome --headless --screenshot`), scripts in the session scratchpad.
- Website (`~/OLIT.github.io`, separate repo): LatchVerify link added to Selected work and the command palette; GitPilot screenshot refreshed for 0.6.0. Committed there, not pushed.
- Checks: cargo fmt/clippy/test, typecheck, lint, vitest (171 tests) before each commit.

### Session 12 — 2026-10-29 (v0.5.1, branch `release/0.5.1`, not pushed)
- User: Linux CI `cargo test` died with "Bus error" while updating the crates.io index (Windows fine). Fixed on main (67d4ed5): rust-cache key bumped, `cargo fetch --locked` with one retry on a fresh index, `cargo test --locked`. Not yet run in CI.
- User asked for 0.5.0 release notes (given in chat), then 0.5.1 on its own branch: auto-fetch every minute plus options under a minute, and the items left out of 0.5.0. Plan approved: intervals off/15 s/30 s/1/5/15/30 min, default 1 min (0.5.0 users who had it off stay off); all six left-out items, the hand keyboard walkthrough replaced by automated keyboard tests.
- Built: `autoFetchSeconds` + settings version 3; PR notices in `useAutoFetch` (`pullNotice`); folder paths in `log` (no `--follow` for folders) + File or folder box; Recover list merged with backups (`recoverRows`, `BackupsSection` removed); `get_all` paging for PR comments and files, `side`/`outdated` on line comments; `DiffViewer` notes; Dialog focus restore (found while writing keyboard tests); keyboard tests with user-event.
- Checks: strict check script, release `.deb` build.

### Session 11 — 2026-10-28 (v0.5.0, branch `release/0.5.0`, not pushed)
- User asked to start 0.5.0 on a new branch, commit a lot, no co-author line, no push, release notes at the end, and to make Arch updates work like Windows (no manual pacman -U). First proposed a fresh plan; the user pointed to the plan from the previous session (`~/.claude/plans/give-me-release-notes-steady-otter.md`), so both were merged (see Roadmap → 0.5.0).
- Built: Arch updates via pacman; GitHub over HTTPS (first off by default, then on by default as the earlier plan said, plus header redaction); Recover; content search; large-repo speed; auto-fetch; editors/terminal/merge tool; PR review + merge + AI explain; issues; tips; accessibility (axe found nested interactive controls and wrong children in the changed-file listbox → grid roles).
- Not done from the plan: A1 Windows tests (needs a Windows CI run), the "PR got new checks/reviews" notification in auto-fetch, `--untracked-files=normal` grouping for huge untracked sets, keyboard walkthrough by hand, a path field in advanced history search (file history covers it).
- Deviation: Recover and Backups stay two sections in Branches (not one merged list); deleted-branch backups are restorable as branches from Backups.
- Checks at the end: strict check script (tsc, eslint, vitest, cargo fmt, clippy -D warnings, cargo test), release `.deb` build (6.0 MB). `makepkg`/pacman install not run this session.
- `npx prettier` was run on one file by mistake and reverted; the project isn't Prettier-formatted, so don't run it.

### Session 10 — 2026-10-25 (v0.4.5, branch `release/0.4.5`, not pushed)
- User asked for release notes for 0.4.2 (given in chat), added "OpenCode for the Assistant" to the 0.4.5 roadmap (user committed it, 18505df), then asked for a 0.4.5 plan; plan approved with: windows opt-in ("Open in new window", focus if open), OpenCode in a renamed Settings → Coding assistant tab, signing for SSH + GPG with global or repository scope.
- Commits: CI (e40462c), OpenCode (f2694b7), signing (0fbd934), flaky picker test fix (a77efed), LFS (1bb3e04), submodules (ee2ecb3), worktrees (ba3b877), windows (8ac6229), test timeouts for slow machines (29bdc91), release (210572f).
- Found and fixed along the way: the Assistant probed Claude Code before settings loaded; `rel_paths` rejects an empty list (submodule "update all"); local-path submodules fail with "transport 'file' not allowed" → plain message; git lists worktrees by path, not creation order (test fix); a component used `status` without taking it from the store, which silently read `window.status` → new `no-restricted-globals` lint rule; a frontend test raced the mocked repository list.
- One commit (0fbd934) went in while a flaky frontend test had failed in that run (the check command didn't stop on it); fixed in a77efed and a strict check script was used for every later commit.
- Visual QA (mocked backend + headless Chromium, as in session 9): Coding assistant settings, Assistant with OpenCode (dark), Commit signing settings, Verified badge, Overview LFS row, LFS-missing banner, Submodules, Worktrees list and dialog.
- Deviation from the plan: no "Open in new window" in the sidebar's repository switcher (one menu item can't have two actions); it's in Repositories, the palette, worktrees and submodules.
- Running three vitest suites at once made several tests (old and new) time out at Testing Library's 1 s wait; waits are now 4 s and tests 20 s, and all pass in three parallel runs (29bdc91).
- After the user found per-push CI too slow: `ci.yml` removed and the Windows tests in `build-installers.yml` made blocking; `release/0.4.5` fast-forwarded into `main` locally (not pushed; commits from then on without the Claude co-author line, at the user's request).
- Checks at the end: strict check script (tsc, eslint, vitest 101, cargo fmt, clippy -D warnings, cargo test 163 + 27 + 1 ignored), release `.deb` build, `makepkg`.

### Session 9 — 2026-10-25 (v0.4.2, released as `v0.4.2`)
- User confirmed 0.4.0 is complete and asked to start 0.4.2, fix the documentation mismatches, work on a new branch, commit as much as possible and not push. First session on the user's own CachyOS machine (Node 26.11, Rust/cargo 1.98, git 2.56); `npm ci` was needed (fresh checkout). Baseline before changes: Rust 102 + 21, vitest 65, all checks pass.
- **Docs** (c7e563e): DEVELOPMENT/CLAUDE/README/INSTALL brought in line with 0.4.0 (stale "most recent", duplicated tracker and README lines, "no file watcher", "no CI", non-existent `ops.rs`/`branches.rs`/`remotes.rs`, Windows "not yet built", version-specific file names).
- **AI** (e8ad89e): `ai::complete` shared by every feature; `explain`, `pr_description`, `conflict_help` with strict JSON parsing; `rewrite.rs` now has one conflict scanner (`scan_conflicts`) behind `resolve_block`, `conflict_blocks` and `replace_block_text`; `git/assist.rs` builds the inputs. Commands `ai_explain` (tagged `ExplainTarget`), `ai_pr_description`, `ai_conflict_help`, `conflict_apply_text`. UI: `ExplainDialog`, `AiNote`/`AiError`, `ConflictHelpDialog` (editable suggestions, applied one at a time, later conflicts renumbered). Store gained `settingsTab`/`openSettings`.
- **GitHub backend** (4a3fa8d): `github.rs`, `git/pulls.rs`, `commands/github.rs`, keychain slots in `secrets.rs`, `settings.github.clientId`, error kinds `githubNotSignedIn`/`githubFailed`. **UI** (ec1b478): Settings → GitHub, `SignInDialog`, `GitHubAccountCard`, clone picker, Pull requests section (Ctrl+7), `CreatePullRequestDialog`.
- Bug found by probing the real endpoint: an unknown client ID makes `/login/device/code` return a bare 404, which read as "couldn't find that repository" → sign-in errors now name the client ID (2ce82cd). Live (opt-in) test checks out octocat/Hello-World#1, a fork PR, over HTTPS: passes.
- Visual QA without Xvfb/xdotool (not installed): Vite with a mocked `__TAURI_INTERNALS__.invoke` and Playwright's cached headless Chromium driven over CDP (scripts kept in the session scratchpad, not in the repo). Checked light/dark and 900×580: Pull requests list, create dialog with AI text, unpushed-branch notice, Settings → GitHub, sign-in code and token views, clone picker (SSH pick fills URL and folder), Explain, conflict help. Found raw backticks in conflict help → rendered as markup (5bbb5f6).
- "Write with AI" with a base branch that isn't fetched now says to fetch first (11db40a).
- CI passes an optional `GITPILOT_GITHUB_CLIENT_ID` repository variable to the builds.
- Release: version 0.4.2 in package.json, Cargo.toml, tauri.conf.json, PKGBUILD (checksum of the local release .deb; `makepkg` built `gitpilot-bin-0.4.2-1` from it).
- Checks at the end: cargo fmt, clippy -D warnings, cargo test 132 unit + 23 integration (+1 ignored live), tsc, eslint, vitest 82, `npm run build`, release `.deb` build (5.8 MB). The release binary wasn't launched (no Xvfb here; it would open on the user's desktop).

### Session 8 — 2026-10-21 (v0.4.0)
- User asked for the whole feature list; split into batches. A–C ship as **0.4.0**; D is planned for **0.4.2** and E for **0.4.5** (see Roadmap); nothing started until the user says 0.4.0 is complete.
- **Batch A** (commit cb0e149): amend (pushed-commit confirmation), undo last commit (soft reset, message back in composer), auto-refresh file watcher skipping ignored paths (setting `autoRefresh`), tags (lightweight/annotated, push, delete local/remote), stash selected files, discard hunk/lines with backup.
- **Batch B** (d1dd026): blame, commit graph (lane layout as a pure tested function; history in date order), file-by-file compare of any refs (three-dot or direct), image before/after previews, dialogs rendered at document top (nested dialogs + Escape).
- **Batch C** (2aed89f): `git/rewrite.rs` — per-block conflict resolution and whole-file sides, interactive rebase from a step list (todo built by `build_todo`, messages via files), `reset_to` soft/mixed/hard, backups under `refs/gitpilot/backups/<ms>-<branch>` (+ `refs/gitpilot/wip/*` for uncommitted tracked changes, `refs/gitpilot/labels/*`), restore backs up current state first. UI: Keep mine/theirs/both in the diff, EditCommitsDialog, ResetDialog, Branches → Backups.
- Verified in the real app (Xvfb) across A–C: discard hunk/lines, undo, amend, tag push, stash file, blame → History, compare, merge conflict resolved per block → commit merge, hard reset + backup, edit commits (remove/combine/reword), restore from backup.
- The session hit its usage limit after Batch C's QA and before its commit; C was committed in the next session after re-running all checks.
- Checks: cargo fmt, clippy -D warnings, cargo test 102 unit + 21 integration, tsc, eslint, vitest 65 — pass.

### Session 7 — 2026-10-21 (v0.3.1)
- User reports: update window showed release notes as raw Markdown; git-ignored files appeared in Changes; no way to ignore files; About buttons did nothing.
- **Links:** capability had `opener:allow-open-url` with no URL scope, so every `openUrl` was rejected (and `void openUrl(...)` hid it) since 0.1.0. Now `{"identifier":"opener:allow-open-url","allow":[{"url":"https://*"}]}`; all calls go through `lib/links.ts::openLink`, which dispatches `gitpilot:link-failed` → store toast with Copy link. Verified in the real app with a logging stand-in `xdg-open`: 0.3.1 opens all three About links; the 0.3.0 AppImage opened none (bug reproduced). Vitest asserts the capability scope.
- **Update notes:** `components/ui/ReleaseNotes.tsx` renders a Markdown subset (headings, bullets, **bold**, `code`, links, tables) and the plain form ("Title" line + "•" bullets, bold lead sentence) as React elements — no HTML injection. `scripts/notes.mjs::plainNotes` converts the CHANGELOG section for `latest.json`, because the dialog that shows notes belongs to the *old* version (0.3.0 and earlier show plain text).
- **Ignored files:** the files the user saw were tracked before the rule existed (status already respected .gitignore). `FileEntry.ignored` from `ls-files -c -i --exclude-standard`; badge + Changes notice with Stop tracking (`git rm --cached -r`, confirmed). `Repo::ignore_add` appends deduplicated single-line patterns to the root .gitignore. `IgnoreDialog`: this file (`/path`, escaped), all `*.ext`, folder, custom; offers stop-tracking for tracked selections. Commands `gitignore_add`, `untrack_paths`.
- Bug found in real-app QA: ignoring with nothing to untrack failed ("No files were selected") → empty check moved before validation; regression assertion added.
- File rows no longer set a native `title` (GTK tooltips covered the context menu); renames keep it.
- Checks: cargo fmt, clippy, cargo test 84 + 18, tsc, eslint, vitest 55 — pass. Real app: ignored badge + notice; right-click → Add to .gitignore → *.log; Stop tracking → staged deletions, files kept on disk. Update notes rendering checked with the app CSS, not inside a real update.

### Session 6 — 2026-10-21 (v0.3.0)
- Objective (user): keep classic blue but allow changing the app colour; stop GitHub PRs showing "context doesn't match" (user confirmed it happens on GitHub's PR page → line endings); rearrange settings; OpenRouter as default AI with the user's key; Claude Code with the user's own Claude account.
- **Accent:** `settings.accent` (preset id or `#rrggbb`, validated in Rust). `src/lib/accent.ts` derives `--accent*`, `--on-accent`, `--focus`, `--selection` per theme in OKLCH (gamut-clamped); "blue" removes overrides so `tokens.css` stays the source of truth. Applied in the store's theme effect. Tailwind gained `--color-focus`. Toned down dark `--selection` chroma after QA (green looked loud).
- **Line endings:** `src-tauri/src/git/eol.rs`. Staged A/M files (`--no-renames`), skip `-text`/binary/`eol=crlf` via `check-attr`, repo convention from `ls-files --eol` (excluding staged files). Flags: HEAD LF → staged CRLF (`lineEndingsOnly` if identical after normalization, else `crlfIntroduced`); new CRLF file in an LF repo. HEAD already CRLF → not flagged. Fix: normalized blob via `hash-object -w --no-filters`, `update-index --cacheinfo`, working file backed up to discard-backups then rewritten. `.gitattributes`: `* text=auto` **prepended** (later lines win; appending would override `*.png binary`). UI: `features/changes/LineEndingNotice.tsx` in the composer; setting `checkLineEndings` (Git → Committing).
- **AI providers:** `AiProviderKind` gains `openRouter` (new default, model `openrouter/auto`) and `claudeCode`. `Settings.settings_version` + `migrate()` moves untouched old defaults (Anthropic, never enabled/acknowledged) to OpenRouter. OpenRouter: `/chat/completions` with `HTTP-Referer`/`X-Title`, `/models` (text-output models, prices per million, free flag), `/key` (usage/limit). Keychain account `ai-openrouter`, env `OPENROUTER_API_KEY`.
- **Claude Code account:** `claude_code::print` runs `claude -p <instruction> --output-format json --tools "" --no-session-persistence --strict-mcp-config --disable-slash-commands [--model m]` in an empty temp dir, rules + diff on stdin (so no newlines in argv — matters for `.cmd` shims on Windows); retries with only essential flags on "unknown option". Login/usage-limit errors mapped to plain messages. `auth_status` parses `claude auth status --json`; `claude_login` opens `claude auth login` in a terminal; Settings re-checks on window focus.
- **Settings:** split into `features/settings/{SettingsView,parts,AppearancePane,AiPane,ClaudeAccount}.tsx`; sections General / Appearance / Git / AI / Claude Code / Updates / About, icons, keyword search.
- Checks: cargo fmt, clippy -D warnings, cargo test 84 unit + 17 integration, tsc, eslint, vitest 42 — all pass.
- Verified in the real app (Xvfb, release build): migration to OpenRouter; green accent across app; CRLF warning on a CRLF-only file + new CRLF file (README untouched) → Convert to LF → only-EOL file disappeared, new file LF, backup written; Claude Code provider produced 3 suggestions ("Claude Code · haiku") with the real CLI; Claude Code pane shows signed-in status.
- Not verified: live OpenRouter calls and model list (openrouter.ai blocked by the sandbox allowlist); "Sign in with Claude" terminal flow on a desktop; Windows behaviour of the new code; OS keychain (no Secret Service in the sandbox).

### Session 1 — 2026-10-20

**Objective:** inspect the environment, establish architecture, build the application end to end.

**Inspected:** working directory was empty (only dotfiles). Ubuntu 24.04, Node 22.22, npm 10.9, Rust 1.97, git 2.43, root access. WebKitGTK dev libraries were missing → installed. Latest Tauri on crates.io is 3.0 alpha; pinned **Tauri 2** per spec.

**Implemented (files):**
- Backend `src-tauri/src/`: `error.rs`, `git/{runner,locate,errors,redact,validate,status,diff,log,refs,repo}.rs`, `db.rs`, `settings.rs`, `secrets.rs`, `ai.rs`, `claude_code.rs`, `state.rs`, `commands/*.rs`, `lib.rs`. Integration tests `tests/git_workflow.rs`.
- Frontend `src/`: design tokens (`styles/`), UI primitives (`components/ui/`), layout (`Sidebar`, `RepoToolbar`, `Toaster`), store (`store/AppStore.tsx`), typed API (`lib/api.ts`), features (onboarding, overview, changes, diff, history, branches, remotes, assistant, settings, repositories, palette). Tests in `*.test.ts(x)`.
- Docs: `README.md`, `CLAUDE.md`, this file.

**Bugs found and fixed during the session:**
- Diff unit-test fixture lost context lines (Rust `\` line continuation strips leading spaces) → rewrote with `concat!`.
- Clippy `field_reassign_with_default` in a settings test.
- Syntax highlighting never visible: `.hl` scope class missing on the diff container.
- Side-by-side diff overflowed (both halves shared one wide scroll width) → split mode now wraps lines with measured row heights.
- Stale measured heights after switching split → unified (gaps) → `virt.measure()` on layout change.
- Hunk header wrapped / "Stage hunk" overlapped section text at narrow widths → header contents pinned to viewport width.
- Settings: segmented controls stretched full width; switch knob escaped its track (missing `left-0`).
- Toolbar made Push primary while the branch was behind → Pull is primary when behind.
- Destructive dialogs auto-focused the close button → Cancel is focused.
- Commit-composer test raced the store's repo opening.

**Checks run (final results):**

| Check | Command | Result |
|---|---|---|
| TypeScript | `npm run typecheck` | pass |
| ESLint | `npm run lint` | pass (0 warnings) |
| Frontend tests | `npm test` | 24/24 pass (6 files) |
| Rust format | `cargo fmt --check` | pass |
| Clippy | `cargo clippy --all-targets -- -D warnings` | pass |
| Rust tests | `cargo test` | 64 unit + 9 integration pass |
| Frontend build | `npm run build` | pass (JS 544 kB / 169 kB gzip) |
| Release + bundles | `npm run tauri build -- --bundles deb,appimage` | pass |
| AppImage launch | ran under Xvfb | launches, restores persisted settings/last repo |
| Windows cross-check | `cargo check --target x86_64-pc-windows-gnu` | **could not run** — target download blocked by network allowlist |

**Manual/visual verification (real app under Xvfb 1440×900, real repos):**
first-run welcome; repositories page incl. missing folder; changes (staged deletion, D/A pair, two-hunk edit, untracked `.env.local`); unified + split diff; staging one hunk via UI then committing with `Ctrl+Enter` (verified with `git log --stat`: only that hunk committed, untracked files untouched); push rejected on diverged branch (plain explanation shown); discard confirmation for an untracked file; branch picker; history with author ≠ committer, merge commit, tag; branches; remotes; overview; assistant; command palette (file + commit search); settings (appearance, AI with keychain unavailable); dark theme; 900×580.

**Important decisions:** see CLAUDE.md "Key decisions". Additionally: AI default model `claude-haiku-5-5` (user-editable); Claude Code launched via terminal emulator on Linux and `CREATE_NEW_CONSOLE` on Windows (no shell, so prompts can't inject commands).

### Session 5 — 2026-10-20 (v0.2.1)
- User hit a dead end in 0.2.0: branch without upstream + remote branch with same name + unrelated history → Push rejected, Pull disabled, and `git pull` refuses unrelated histories.
- Backend: `RepoStatus.remote_twin` (same-named remote branch for an unlinked branch: ahead/behind/unrelated). `pull(default, PullOptions { strategy, allow_unrelated })` pulls from the twin and sets upstream on success or conflict. New `ErrorKind::Diverged` / `UnrelatedHistories`; an ff-only "diverged" with no merge base is reported as unrelated.
- UI: `features/sync/usePull.tsx` (Merge/Rebase choice; Combine histories with acknowledgement), toolbar twin display ("not linked"), Pull enabled for twins, toast actions ("Pull now" on rejected push). Palette uses the same hook.
- Tests: 70 unit + 16 integration (new: unlinked unrelated branch end to end; diverged pull + merge override); vitest 32. Verified in the real app on a reproduction: Push rejected → Pull now → unrelated dialog → Combine → linked → Push → up to date (git log confirmed).

### Session 4 — 2026-10-20 (v0.2.0, same version)
- Objective: nicer Windows installers; update in place instead of uninstall/reinstall.
- Installer art: `packaging/windows/*.bmp` generated by `art-src/make-art.sh` (IBM Plex from the bundled fonts). NSIS sidebar 164×314, header 150×57; WiX dialog 493×312, banner 493×58. Publisher/copyright/homepage set. **Previewed with a mock-up only; not seen in a real Windows installer.**
- Updates: `tauri-plugin-updater` + `tauri-plugin-process`. `UpdateProvider` (startup check ≤1/day, manual check), sidebar `UpdateNotice`, `UpdateDialog` (notes, progress, restart), Settings → General → Updates (`checkForUpdates` setting). `update_support` command reports install kind; Arch package writes `/usr/share/gitpilot/package-manager` = `pacman` so the app defers to pacman.
- Signing key: minisign pair generated in session; public key in `tauri.conf.json`. Private key + password handed to the user out of band (NOT in the repo) for the `TAURI_SIGNING_PRIVATE_KEY*` secrets.
- CI: update artifacts only when the key secret exists; `update-manifest` job builds `latest.json` via `scripts/make-latest-json.mjs`; release job checks tag == version and publishes a full release (pre-releases aren't served by `releases/latest`).
- **End-to-end verified (Linux AppImage):** old 0.2.0 build pointed at a local server offering a signed 0.2.1 → found on startup → Update now → file replaced (checksum = 0.2.1) → Restart → About shows 0.2.1. Run twice; second run also via keyboard only.
- Bugs found: dialog focus stayed on a removed button after install (Enter did nothing) → focus moves to Restart; UI version came from Cargo, not the version the updater compares → now `package_info()`.
- Not verified: Windows in-app update (NSIS/MSI passive install), .deb update via pkexec, real GitHub-hosted latest.json.

### Session 3 — 2026-10-20 (v0.2.0)
- Objective: fix the four limitations from the 0.1.0 release notes.
- **Line staging:** `git/diff.rs::patch_for_lines` builds a single-hunk patch from selected line indices (forward: unselected `+` dropped, unselected `-` → context; reverse/unstage: the mirror). Deletions and additions are paired per change block so partial selections keep natural line order (found by an integration test that produced `a c B d` before the fix). Applied with `git apply --cached --recount`. UI: clickable `+`/`−` markers in `DiffViewer` (unified + split), selection limited to one hunk, Shift-click ranges, "Stage N lines" in the hunk header.
- **Cancellation:** `runner::run_streaming` takes `Option<&Notify>`; network git runs in its own process group (Unix) and cancel sends SIGTERM to the group, waits ≤5 s, then SIGKILL (Windows: `taskkill /T`). Without the process group the ssh helper outlived git — caught by a regression test (verified the test fails without the fix). Registry in `state.rs` (`begin_cancellable`, `op_cancel` command, keys `clone` / `repo:<id>`). Cancelled clone removes the partial folder (or empties a pre-existing empty one). Pull deliberately not cancellable.
- **Integration ops:** `merge`, `rebase` (confirmed), `cherry_pick` / `revert` (merge commits use `-m 1`), `sequence(continue|skip|abort)` (skip/abort confirmed). `GIT_EDITOR=:` so `--continue` never opens an editor. UI: Branches menu (Merge/Rebase), Compare dialog (Cherry-pick on commits only on the other branch), History (Revert), `OperationBanner` in Changes, toolbar shows "Rebase in progress" and blocks push/pull mid-operation. `useIntegrate` treats conflict stops as pauses and jumps to Changes.
- **Signing:** workflow imports a `.pfx` from secrets `WINDOWS_CERTIFICATE` / `WINDOWS_CERTIFICATE_PASSWORD` and passes `certificateThumbprint` via `--config`; unsigned build + warning otherwise. Not exercised (no certificate). `docs/CODE_SIGNING.md` documents providers.
- **Bug found in QA:** dialogs focused the × button on open (showModal default), so Enter closed confirm dialogs and `autoFocus` fields never got focus. Fixed in `Dialog.tsx` (`data-autofocus`), with tests.
- Checks: tsc, eslint, vitest 31/31, cargo fmt, clippy -D warnings, cargo test 66 unit + 14 integration — all pass. Release deb/AppImage/Arch package built.
- UI verified in the real app: paused rebase banner → resolve → Continue (git log confirmed); stage 2 of 3 lines (git diff --cached confirmed); fetch against a hanging ssh helper → Cancel (no git/ssh processes or lock files left); rebase dialog force-push acknowledgement; merge via Enter (merge commit confirmed); revert from History (revert commit confirmed).
- Not verified: clone "Stop cloning" button by hand (backend covered by tests), cherry-pick button by hand (backend covered), Windows build of the new code, signing.

### Session 2 — 2026-10-20
- Objective: Windows MSI and a CachyOS package, with install instructions.
- Windows target still can't be downloaded here (network allowlist), so added `.github/workflows/build-installers.yml`: builds MSI + NSIS on `windows-latest` (Rust tests run but don't block the installer), deb + AppImage + Arch package on `ubuntu-24.04`, and publishes a GitHub Release on `v*` tags. YAML validated locally; workflow not run yet.
- Added `packaging/arch/PKGBUILD` (`gitpilot-bin`, repackages the .deb; pinned sha256). Built `gitpilot-bin-0.1.0-1-x86_64.pkg.tar.zst` with makepkg 6.0.2 on Ubuntu; contents and metadata inspected. Binary needs glibc ≥ 2.39 (CachyOS ships newer).
- Added `INSTALL.md`.
- Next: run the workflow, test the MSI on Windows, and `pacman -U` the package on CachyOS.

## Current implementation details

- **Status refresh:** on window focus, after every operation, manually (F5 / Ctrl+R / toolbar), and when files change on disk (`watch.rs`, setting `autoRefresh`, ignored folders not watched, debounced).
- **Operations:** one at a time per window (`run()` in the store); per-repo async mutex in the backend for mutating commands.
- **Timeouts:** local git 120 s; network 15 min. Fetch/push/clone can be cancelled; pull can't (stopping mid-merge could leave a half-updated tree).
- **File list:** not virtualized (diff is). Thousands of changed files will render slowly.
- **Syntax highlighting:** per line with highlight.js (24 languages); multi-line constructs may be mis-colored.
- **Partial staging:** hunks and lines. Backend regenerates the diff and matches the hunk header byte-exactly; refuses if the hunk changed. Line selections are per hunk.
- **Discard:** tracked → backup copy in `<app_data>/discard-backups/<ms-timestamp>/` then `git restore --worktree`; untracked → OS trash, only after `git ls-files --others` confirms they're untracked.
- **Conflicts:** shown with ours/theirs regions; "Mark as resolved" stages. "Stage everything" deliberately skips conflicted files.
- **Merge/rebase/cherry-pick/revert:** started from the UI or a terminal; Continue/Skip/Abort in the Changes banner. Interactive rebase via Edit commits (0.4.0).
- **AI:** off by default; requires privacy acknowledgement; sensitive file patterns excluded, 48 k char cap; errors never replaced with fabricated output. Inputs: commit messages = staged diff; explain = a commit's diff or one file's changes (untracked files as added); PR description = commit messages (max 100) + diff `base...HEAD`; conflict help = the file's conflict blocks with 8 lines of context (sensitive files refused). Conflict suggestions apply only if the block is unchanged.
- **GitHub:** api.github.com only, 30 s timeout, `X-GitHub-Api-Version: 2022-11-28`. Repository list: up to 10 pages × 100, sorted by last push, filtered client-side. Pull requests: one GraphQL query, 50 most recently updated open PRs. The link to GitHub prefers the current branch's remote, then `origin`, then the first github.com remote; forks show the parent's PRs by default. Creating a PR requires the branch to be pushed with nothing ahead; `head` is `owner:branch` across forks. Device flow: device code kept in `AppState`, waiting is cancellable (`op_cancel("github-login")`), slow_down honoured, network blips retried.
- **Keychain:** Linux Secret Service via `keyring` (sync-secret-service + crypto-rust); in headless/no-DBus environments the UI shows the env-var fallback.
- **Accessibility:** labels on icon buttons, tooltips, roles for lists/menus/dialogs, keyboard navigation, focus rings, non-color status. Not tested with a screen reader.

## Known issues

1. **Windows:** user reported on 2026-10-21 that all features work on Windows (0.3.x installers built by CI). Not tested in this environment (no Windows host); CI still builds installers without running the test suite on Windows.
2. **AI providers other than Claude Code not tested live** — the Claude Code provider was verified in the real app (session 6). Request shapes for OpenRouter, the Anthropic Messages API (`anthropic-version: 2023-06-01`) and OpenAI-compatible `/chat/completions` are written to the documented formats and unit-tested, but no real call was made from this environment.
3. **Real Claude Code session not observed** — with the real CLI in this sandbox the terminal opened and closed immediately (the sandboxed CLI exits); the mechanism was verified with a stand-in executable. Check on a normal desktop.
4. **Detection of a hanging `claude --version`** waits up to 10 s before the Assistant enables its launch button.
5. **No checks on push or PRs (by choice, session 10):** a per-push workflow was tried in 0.4.5 and removed because it took too long; the user tests features by hand. Checks run only in `build-installers.yml` (tags `v*`, manual runs): Linux runs everything before building, and Windows `cargo test` now has to pass before the Windows installers are built. The Rust tests have not passed on Windows in CI yet, so the first Windows build may need fixes.
6. **GitHub features not used with a real account yet** (session 9): no OAuth app client ID exists for GitPilot, so "In the browser" sign-in is hidden unless one is entered in Settings → GitHub or built in (`GITPILOT_GITHUB_CLIENT_ID`, CI repository variable). The token sign-in, repository list, pull request list/create and the AI features were not exercised against the real services from this environment (no token or AI key used). Verified live: public API response shapes, the device-code error for an unknown client ID, and checking out a fork pull request over HTTPS.
7. **Multiple windows not run in the real app yet** (session 10): no desktop session was used; window creation, the `repo-*` capability and watch release on close are unverified by hand.
8. **GPG signing not exercised:** key listing is unit-tested from `--with-colons` output; signing a commit with GPG and its Verified status were not run.
9. **Arch in-app update not run end to end** (session 11): needs a signed release with the `linux-x86_64-pacman` entry and an Arch install. Moving from 0.4.5 still needs one manual `pacman -U`. If pacman's database is locked (another pacman running), the update fails with "pacman couldn't install the update" and the technical details.
10. **GitHub review, issues and HTTPS sign-in not used against GitHub yet** (session 11): request shapes follow the REST docs (`pulls/{n}`, `/files`, `/reviews`, `/comments`, `issues/{n}/comments`, `commits/{sha}/check-runs` + `/status`, `PUT pulls/{n}/merge` with `sha`, `DELETE git/refs/heads/…`, `issues`); parsers unit-tested with sample JSON. Pull request files: GitHub stops at 3000 files and leaves out patches for big/binary files (shown as "No preview from GitHub").
11. **Merge tool and editor launches not run on the desktop** (session 11): `git mergetool` is integration-tested with a stub tool; GUI tools (meld etc.) and editor windows were not opened.
12. **Pull request comments:** at most 1000 of each kind (comments, reviews, line comments) are read; line comments on lines a later commit changed ("outdated") are listed in the conversation only.
13. **0.6.0 GitHub actions not used against GitHub yet** (session 13): line comments (`POST pulls/{n}/comments` with `line`/`side`/`commit_id`), replies (`comments/{id}/replies`), `markPullRequestReadyForReview` (GraphQL), `requested_reviewers`, `PUT issues/{n}/labels`, `/labels`, `/assignees` and `actions/runs?head_sha=` + `rerun-failed-jobs` follow the REST docs; parsers unit-tested, UI tested with a mocked backend. Re-running needs write access and only covers GitHub Actions. Suggested changes are written (GitHub's `suggestion` block) but can't be committed from GitPilot.
14. **Desktop notifications not shown on a real desktop yet** (session 13): `tauri-plugin-notification` is wired (permission asked when the setting is turned on); only the frontend logic is tested.

15. **Remote control, what has not been tried** (session 15): one phone has been paired and used against 0.7.0. Not exercised by hand: several computers in one phone app, several phones at once, a phone whose clock is badly wrong (the five-minute window is unit-tested only), pairing again after Remove, and the phone app installed to the home screen rather than opened in a tab. 0.7.1's channel recreation is tested against the live relay with curl and in unit tests, but not yet by leaving a computer off overnight. A command in flight when the relay restarts is still lost rather than delivered late — the phone retries, the computer doesn't.
16. **No notifications on the phone yet** (session 15): the phone shows news only while it is open. Background push needs the Android app (0.7.x) or Web Push with VAPID keys, neither of which is built.

17. **0.8.0's remote work not yet run against real hardware** (session 16): the asking, the rate limit, the activity log and the kept answers are unit- and integration-tested, including against a stub relay, but no real phone has met 0.8.0's question and no two real computers have been paired. Unverified by hand: a device left to work unattended with Always allow, the 30 s refusal when nobody is at the computer, the relay restarting while a command is in flight between two computers, and the Remote computers pane over a slow mobile connection. The file explorer, the timeline and Graph have not been seen in the running app either — they are covered by component tests with a mocked backend and by integration tests against real temporary repositories.

18. **The attribution check reports what is written down, nothing else** (session 16): an agent that leaves no trailer, no bot address and no product author name is indistinguishable from a person, and GitPilot says so rather than guessing from the code. A repository with a house rule against attribution trailers -- GitPilot's own -- therefore reads as entirely human, correctly. Lines rewritten by a later commit are credited to that commit, as blame has always worked.

19. **~~The tree layout~~ — removed in 0.8.2** (session 18): the user looked at it in the running app, said no to
the tree, no to a fitted linear version and no to a horizontal one, and asked for the view to go. It has gone, with
`src/lib/tree.ts`. History's lane layout (`src/lib/graph.ts`) is untouched and still drawn down the side of the list.

20. **0.8.1 and 0.8.2 have barely been seen in the running app** (sessions 17–18): 0.8.1 was installed and opened on
the user's desktop, and Graph was looked at there — which is how it came to be removed. The rest of 0.8.1 (the file
timeline, the roomier explorer, Remove agent credits, the sidebar arranging) and all of 0.8.2 are covered by component
tests with a mocked backend and, for the Rust parts, integration tests on real temporary repositories, but have not been
clicked through on a desktop.

21. **The credit remover reads what is written, same as the check does** (session 17): it finds a credit line by its shape -- a trailer whose value names a known agent, or a line that both names one and says it generated the commit. An agent that signs itself some other way is not found, and a commit whose whole message is the credit is deliberately left alone rather than emptied. It cannot rewrite across a merge, because `rebase_interactive` cannot.

22. **0.8.5's setting-up, what has not been run** (session 19): the Rust suite (`gitpilot mcp` tests included)
passed on the Windows CI runner for the release, but nothing has been used on a real Windows machine — winget's
`OpenJS.NodeJS.LTS` on a clean machine, finding npm after winget installs it, the `.cmd`-shim bypass, and `gitpilot
mcp` started by a GUI-subsystem `.exe` with piped stdio. On Linux the command shapes, both installs and the MCP
handshake were run against the real tools, but the Settings page has not been clicked through in the running app.
OpenCode's side of `gitpilot mcp` is unconfirmed: OpenCode 2.2.5's own `mcp list` crashes against its background
service and prints "No MCP servers configured" with `--standalone` for every layout tried, so only `opencode debug
config` reading the entry was seen. The AddServer box splits the command on whitespace, so an argument containing a
space can't be typed there (fixed in 0.8.6: one field per argument).
23. **Pre-releases have not been exercised against a real pre-release** (session 18): `newer_than` and `newest_of` are
unit-tested, including a beta against the release it leads to, but no pre-release has ever been published for GitPilot,
so the switch has not seen a live one.

24. **`gitpilot mcp` used from a real Claude Code session — what it found** (session 20). **The three bugs below are
fixed in 0.8.6-1** (unit tests in `attribution.rs`, integration tests in `tests/explorer.rs` and
`tests/mcp_server.rs`); kept here as the record of what a real agent session showed. Installed 0.8.5, nine repositories registered. Every tool answered correctly, and `.env`, absolute paths,
`-`-leading branches and unknown repositories were refused with readable messages. Wrong or uneven:
- **False agent credits.** `agent_for` matches bare product names (`"claude code"`, `"copilot"`, `"windsurf"`,
  `"antigravity"`, `"chatgpt"`, `"openhands"`, `"opendevin"`, `"codeium"`) anywhere in the message, so
  `e6cd843`, which only says "install Claude Code", credits all 600 lines of `src-tauri/src/mcp.rs` to Claude Code.
  Affects Files → Who wrote it in the app as well as `file_credits`. Known issue #18's "reads as entirely human" is
  therefore not true of GitPilot's own repository today.
- **A path that doesn't exist** gets `"gap": "untracked"` from `file_credits` (`attribution_gap` never reaches the
  `Missing` check when the path is in neither the index nor `HEAD`).
- **`file_timeline` and `file_credits` don't apply `ai::is_sensitive`**; only `file_diff` does. No contents leak
  (subjects and line counts only), but the rule is uneven.
- Not exercised live: `../` paths. Claude Code's own auto-mode blocked the call before it reached GitPilot;
  `tests/mcp_server.rs` covers it.

25. **0.8.6's new paths that have not been run for real** (session 21): Claude Code's direct install (`native.rs`:
the download and checksum are the same code as OpenCode's, which was run, but `<claude> install` with stdin closed
and no terminal has not); either direct install on a real Linux desktop; the Antigravity IDE's Linux binary name;
`file_open_default` on Linux (xdg-open) and Windows; Watch live against a real agent; remote servers and `--env`
through the real tools from the app (the argument shapes were run by hand against the real CLIs). Agent detection on Linux (`/proc/<pid>/cwd`; only Windows was run) and for agents other than Claude Code and
OpenCode (their program names and package markers are from their documentation, not observed).

26. **Token burner's "say what to do" bar, what has not been run** (session 23): Windows voice typing with a real voice (the button and the
pause-means-submit rule are tested with typed text only); any of it on Linux, where there is no microphone button;
AI plans through a provider other than Claude Code.
27. **0.8.9's preview and Undo not clicked through in the installed app** (session 24): run in the real interface against
    the real git layer through a bridge, not in the Tauri window. Pull's Undo has not been run against a real remote.
    Conflict prediction needs Git 2.38+ (`merge-tree --write-tree`); on older Git the preview says it couldn't check.
    For a rebase it predicts the end result, not commit by commit, so a rebase can stop on a commit the preview didn't name.

## Roadmap (agreed with the user, 2026-10-21)

**0.4.2 — Batch D: GitHub and AI** (implemented in session 9; see Known issues #8 for what still needs a real account)
1. Sign in with GitHub (OAuth device flow; needs the user's OAuth App Client ID, otherwise personal access token fallback; token in the OS keychain).
2. Clone from your GitHub repo list (search).
3. Pull requests: open a PR for the current branch, list open PRs with status/checks, check out a PR locally, open on GitHub.
4. AI: explain a commit or diff.
5. AI: write a PR description from the branch's commits.
6. AI: conflict help (suggested resolution + explanation; user applies it).

**0.4.5 — Batch E: bigger additions** (implemented in session 10; item 7 still needs a real-app check)
7. Multiple windows (a repository per window).
8. Worktrees.
9. Submodules (list, init, update).
10. Git LFS (tracked files, track new types, warn if LFS missing).
11. Commit signing setup (GPG/SSH) + "Verified" mark in History.
12. CI: run the full test suite on Windows and Linux (done as a gate in the installer build; per-push runs dropped at the user's request).
13. Assistant: choose between Claude Code and OpenCode (`opencode` CLI) — detect it, launch it in a terminal in the repository with the selected prompt, and switch in Settings (added at the user's request, 2026-10-25).

**0.5.0** (plan agreed 2026-10-25, extended 2026-10-28; branch `release/0.5.0`; implemented in session 11 except where noted)
- Arch/CachyOS in-app updates: signed `.pkg.tar.zst` in `latest.json` (`linux-x86_64-pacman`), installed with `pkexec pacman -U` (added 2026-10-28). Done.
- A1. Windows tests pass — **open**: needs a Windows CI run; the user starts it and shares failures.
- A2. Large repo speed: virtualized changed-file list, narrower `.gitignore` check, perf test. Done (no `--untracked-files=normal` grouping).
- B3. GitHub sign-in for Git over HTTPS (github.com only, header via `GIT_CONFIG_*`, on by default when signed in, header redacted). Done.
- B4. Review pull requests in the app (files, conversation, checks, comment/approve/request changes, merge, delete branch, AI explain). Done.
- B5. Issues (list, search, create, Start work → branch, "Fixes #n" in the PR). Done.
- C6. Recover lost work (reflog in plain language, lost commits marked, force-deleted branches backed up, Branches → Recover, History → Show earlier states). Done.
- C7. Auto-fetch (`autoFetchMinutes`) with "new commits" toasts. Done (PR checks/review toast not done).
- C8. Open in editor / terminal; external merge tool for conflicts. Done.
- C9. Search history by content (`-S`/`-G`), date range. Done (no separate path field).
- D10. Beginner tips (`settings.tips`, `dismissedTips`). Done.
- D11. Accessibility pass (axe in tests, aria-live), sidebar auto-collapse at narrow widths, app-styled tooltips for `title`. Done (no manual keyboard walkthrough).
- E. Release: version bump, docs, changelog, release notes. Done.

**0.7.0 — Remote control from the phone** (design agreed 2026-11-14, not started; full design in `docs/REMOTE_CONTROL.md`)
- Phone ↔ computer through GitHub (an end-to-end encrypted secret gist as the mailbox), so it works anywhere with no server of our own.
- Web app first (PWA on GitHub Pages, `remote/`), then a native Android app with Tauri mobile (0.7.x).
- The phone can see status, fetch / pull / push (never force), stage and commit, and get notifications.
- Off by default; pair with a QR code; same GitHub account on both sides; the token needs the `gist` scope.
- Build starts when the user says so; open questions are listed at the end of the design.

## Next-session handoff

**0.6.0 (session 13):** branch `release/0.6.0` is committed, not pushed. Before releasing:
1. On a test pull request in the real app: comment on a line, Suggest a change, reply in a thread, Ready for review on a draft, Ask for a review, Edit labels, Re-run failed checks (needs a failed Actions run and write access).
2. Turn on Settings → General → Desktop notifications (the OS may ask), put another window in front and wait for a background fetch notice. Point a repository at an HTTPS remote that needs a password and check the one-time notice.
3. Turn on Fun mode and try Pull, Push, Fetch and Commit with the mouse and with the keyboard.
4. Push the branch, run `build-installers.yml`, merge, tag `v0.6.0`. `packaging/arch/PKGBUILD` has `pkgver=0.6.0`; update its checksum from the release .deb if you build by hand.
5. Push `~/OLIT.github.io` (LatchVerify link and new screenshot are committed there).

**0.5.1 (session 12):** branch `release/0.5.1` is committed, not pushed. Before releasing:
1. Push `main` (has the CI fix) and the branch; run "Run workflow" on `build-installers.yml` and check the Linux job gets past `cargo fetch`/`cargo test`.
2. Real app: background fetch at 15 s; a PR whose checks change shows a notice within about a minute; PR Files tab shows line comments; History → advanced → `src/`; Recover shows backups and Restore works; Escape/Close returns focus.
3. Merge to main, tag `v0.5.1`, push the tag.


**0.5.0 (session 11):** branch `release/0.5.0` is committed, not pushed. Before releasing:
1. Push the branch and start "Run workflow" on `build-installers.yml` for it: this runs the Windows tests (plan item A1) and builds every package, including the signed Arch package. Fix whatever Windows reports.
2. In the real app (`npm run tauri dev`): Pull requests → Review (files, conversation, checks, comment, approve, merge on a test PR), Issues → Start work, clone a private repo over HTTPS with only the GitHub sign-in, Open in editor / terminal / merge tool, Recover after a hard reset, background fetch notification.
3. Release: merge to main, tag `v0.5.0`, push the tag. Install 0.5.0 on Arch with `sudo pacman -U` once; the next release should then update from the app (check the password prompt and that pacman shows the new version).
4. `packaging/arch/PKGBUILD` has `pkgver=0.5.0`; CI replaces the checksums with SKIP. Update the pinned checksum from the release .deb if you build it by hand.

**Earlier (0.4.5):**

**Continue with:** branch `release/0.4.5` is complete and committed but not pushed. Before releasing:
1. Test the features by hand (below). The checks run when you start the installer build (tag `v0.4.5` or "Run workflow"); the Windows job now stops if Windows tests fail, so fix whatever it reports (likely candidates: path separators in tests, `ssh-keygen`/signing on the runner).
2. Real app (`npm run tauri dev`): Repositories → Open in new window; check the window opens on the right repository, settings changes apply to both windows, closing it stops its file watching, and clone/cancel works in each window.
3. OpenCode: Settings → Coding assistant → OpenCode, then Assistant → Open in OpenCode (a terminal opens in the repository with the prompt).
4. Signing with your own key: Settings → Git → Commit signing → choose your SSH key → commit → History shows Verified. GPG if you use it.
5. Install git-lfs and check Overview → Large files (track a type, set up LFS for the repository).
6. Merge to main, tag `v0.4.5`, push the tag. `packaging/arch/PKGBUILD` has the checksum of the local .deb; update it from the release asset if the CI build is released.

0.4.2 items still to try with a real account: GitHub sign-in, repository list, pull requests (list/create/check out), AI explain / PR description / conflict help with a live provider; "In the browser" sign-in needs an OAuth app client ID (Settings → GitHub or the `GITPILOT_GITHUB_CLIENT_ID` repository variable).

Still unverified from earlier releases (each needs a hands-on check by the user or on a machine with network access and a desktop session):
1. OpenRouter end to end: save key → key verified → model list → suggestion. Then Anthropic and an OpenAI-compatible endpoint (e.g. Ollama `http://localhost:11434/v1`).
2. "Sign in with Claude": the terminal opens `claude auth login` and the status flips after returning to GitPilot.
3. In-app updates for the Windows installers and the .deb package (AppImage is verified).
4. Arch package installed with `pacman -U` on a real Arch/CachyOS system.

**QA harness (Linux):** with Xvfb/xdotool (Ubuntu sandbox, sessions 1–8): Xvfb `:99` at 1440×900, `xdotool` for input, `import` for screenshots, env `WEBKIT_DISABLE_DMABUF_RENDERER=1 WEBKIT_DISABLE_COMPOSITING_MODE=1`. Without them (the user's CachyOS machine, sessions 9–10): Vite started through its JS API with a script injected that mocks `window.__TAURI_INTERNALS__.invoke`, screenshotted with Playwright's cached headless Chromium over the DevTools protocol (scripts lived in the session scratchpad). Note: `cargo test`/`cargo clippy` rebuild `target/debug/gitpilot` in dev-server mode — use `target/release/gitpilot` or `npm run tauri dev` for manual runs.
