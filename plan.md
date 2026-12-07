# GitPilot roadmap to 1.0

## 0.6.0: working with others

**Pull requests:**
- Comment on a line from the diff and reply to existing comments.
- Suggested changes.
- Mark a draft ready, request reviewers, add labels.
- Re-run failed checks.

**Background fetch:**
- One notice when a remote needs a password, instead of skipping silently.
- Optional desktop notifications when GitPilot isn't in front (new notification permission, off by default).

**Small UI overhaul** (added 2026-11-11):
- Spacing and density: even padding, row heights and font sizes across views.
- Sidebar and toolbar: grouping, icons, active states, branch and sync controls.
- Colours and contrast: retune surface, border and text tokens (light and dark).
- Pull request dialog: new layout for line comments, replies, reviewers and labels.

**Fun mode** (added 2026-11-11): pull by hauling a rope, push a car up a hill, throw a ball to fetch, stamp to commit. Off by default, always skippable.

**Docs:** remove the outdated known issues.

## 0.7.0: remote control from your phone

Done, and used end to end. Pair a phone with a QR code and drive GitPilot from anywhere: no
account, no token, and nothing readable passing through the relay in the middle. The design is in
`docs/REMOTE_CONTROL.md`.

- Phone app at `olittechnologies.co.in/remote/`; the relay lives inside the existing Flask app.
- The phone can list repositories, open one, read a file's changes, stage, unstage, commit, fetch,
  pull and push (after a confirmation tap). Never a force push.
- 0.7.1: pairing survives a restart (the channel is derived from the key), several computers in one
  phone app, a green dot for whether GitPilot is running, and a calmer, livelier phone UI.
- 0.7.x: seeing a file's changes on the phone, and an Android app built with Tauri mobile with
  background notifications.

## 0.8.0: a bigger reach, and seeing your repository

Remote control grown up, and three new ways to look at a repository.

- Remote control tested properly: the whole sealed-envelope path covered end to end, several
  computers in one phone app, a badly wrong phone clock, re-pairing after Remove, and a relay
  restart in the middle of a command.
- Control one computer from another: pair two GitPilots and drive the far one from a pane in the
  app, over the same relay and the same small set of allowed commands.
- Remote control hardened: a confirmation on the computer before anything that changes it, an
  activity log of what each device did, rate limiting, and the threat model written down.
- File explorer: browse the whole working tree as a tree, with each file's Git status, and open a
  single file in your editor.
- Antigravity IDE alongside the editors GitPilot already finds.
- File change tracker: one view of how a single file evolved, commit by commit, with each change.
- Repository visualization: every commit drawn as a graph you can zoom and move around.
- Per-device permissions, an attribution check in Files, earlier versions in Updates, every
  installed editor found, an icon per file format, token burner mode. *(Added during the release:
  the first pass was sent back.)*

**Left for 0.8.5:** Graph is shipped marked WIP. Limbs can cross on a history with many branches
alive at once, because angles are shared by subtree weight with no collision pass. A real layout
needs one, plus a minimap and a way to filter to a branch.

## 0.8.5: safety, understanding, and big repositories

Moved here from 0.7.0, which became remote control.

- Undo the last operation (pull, merge, rebase, reset, cherry-pick) from a toast, with a confirmation first.
- Bisect, guided: mark commits "good" or "bad" to find the one that broke something, with plain explanations and Stop.
- Preview before merge or rebase: which commits will come in, which files may conflict.
- Conflict resolver: a three-way view (base, yours, theirs).
- Stashes: see what a stash contains, and apply a single file from it.

Also, big repositories and speed:

- Lay out only the visible part of the history graph.
- Show huge untracked folders as one row.
- Sparse checkout and partial clone in the UI (big monorepos).
- Faster startup and lower memory use, measured with tests like the 50,000-file one.

## 0.9.0: feature freeze, release candidate

No new features from here on. This release proves everything works for real:

- Check every half-verified feature against the real services:
  - GitHub sign-in, pull request review, issues, HTTPS sign-in
  - AI providers other than Claude Code
  - the Arch in-app update end to end
  - multiple windows, GPG signing, editors and merge tools
- A keyboard and screen-reader pass by hand.
- Copy diagnostics (version, OS, Git version, recent errors with secrets removed) for bug reports.
- Export and import settings.
- A user guide.

**Needs you:**
- A Windows code-signing certificate, so SmartScreen stops warning.
- A GitHub OAuth app, so the browser sign-in is built in.
- One or more release-candidate builds (0.9.1, 0.9.2…) until there are no known serious bugs.

## 1.0.0: final

- Only bug fixes from the 0.9 releases.
- The settings file format and data folder are guaranteed stable from here on.
- Final docs (README, install guide, changelog) and the release.

After 1.0: only bug-fix releases (1.0.x). Anything new goes in a later plan.
