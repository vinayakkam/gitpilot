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

## 0.8.1: the bugs, the tree, and the groundwork

- Who wrote it answers instead of failing on the six ordinary kinds of file blame cannot speak
  for (never committed, binary, a submodule, empty, tracked but not on disk, and any file at all
  before the first commit), and counts one person as one person however many ways they have
  signed their commits.
- Remove agent credits: take `Co-Authored-By` and "Generated with" lines for coding agents back
  out of commit messages, through the same backed-up path as editing commits by hand.
- Graph redrawn as a tree whose limbs cannot cross: nested wedges, the heaviest child keeping the
  middle, branch swing capped in pixels, and tapering wood instead of strokes. **Still marked
  WIP** until it has been lived with.
- The per-file timeline redrawn as a timeline; a calmer file explorer.
- Settings → Appearance arranges the sidebar.
- The framework for the command line and the MCP installer (below), read-only.

## 0.8.5: setting the coding tools up, safety, understanding, and big repositories

### Installing the coding tools, and GitPilot as an MCP server — **done, waiting to ship**

0.8.1 built the half that reads and 0.8.2 pointed it at the right thing: not GitPilot's own
`gitpilot` launcher, but the tools the user actually runs. The doing half is written and sits on
a branch for this release rather than going out as a patch:

- **Install Claude Code and OpenCode from Settings.** `npm install -g` with a fixed argument
  vector, for the user only, then the tool is run to prove it is really there.
- **Node.js first on Windows**, with winget, when npm is missing. Afterwards npm and the newly
  installed tool are looked for where an installer puts them, because this process's `PATH` is
  from before the install. On Linux GitPilot says what to install rather than reaching for sudo.
- **MCP servers added and removed through each tool's own `mcp add` / `mcp remove`**, never by
  GitPilot rewriting a configuration file that belongs to somebody else's program. GitPilot
  registers itself as the read-only server `gitpilot` with one button.
- **Every step shown twice**: the command before it runs, and the command with its output after,
  failures included, so a half-finished install says which half.

Still to do here: run it end to end on a machine with neither tool and no Node, check winget's
package id on a clean Windows, and confirm both `mcp add` shapes against the installed tools
rather than against their documentation.

### Safety and understanding

Moved here from 0.7.0, which became remote control.

- Undo the last operation (pull, merge, rebase, reset, cherry-pick) from a toast, with a confirmation first. **Done in 0.8.9.**
- Bisect, guided: mark commits "good" or "bad" to find the one that broke something, with plain explanations and Stop.
- Preview before merge or rebase: which commits will come in, which files may conflict. **Done in 0.8.9.**
- Conflict resolver: a three-way view (base, yours, theirs).
- Stashes: see what a stash contains, and apply a single file from it.

### Big repositories and speed

- Lay out only the visible part of the history graph.
- Show huge untracked folders as one row.
- Sparse checkout and partial clone in the UI (big monorepos).
- Faster startup and lower memory use, measured with tests like the 50,000-file one.

## 0.8.6: the MCP server's bugs, and an installer a beginner can finish

Planned 2026-12-10, after `gitpilot mcp` was tested from a real Claude Code session against the user's
nine repositories (DEVELOPMENT.md → Known issues #24 has the evidence). All six tools answered, and the
safety checks held: `.env` refused, absolute paths refused, a branch starting with `-` refused, unknown
repositories named, binary files reported as binary, a 46 KB diff returned whole.

### Bugs to fix — **done, released in the pre-release 0.8.6-1**

- **Agent credits from words, not from credits.** `agent_for` (`git/attribution.rs`) looks for
  `"claude code"`, `"copilot"`, `"windsurf"`, `"antigravity"`, `"chatgpt"`, `"openhands"`,
  `"opendevin"` and `"codeium"` anywhere in the commit message. A commit that only *mentions* a
  product is credited to it: `e6cd843` ("…install Claude Code or…", no trailer) makes `mcp.rs` 100%
  Claude Code in both `file_credits` and Files → Who wrote it. GitPilot's own history talks about
  these tools constantly, so most of its files read wrong. Fix: look in the message only at credit
  lines (`Co-authored-by:` / `Generated-by:` trailers and "Generated with …" lines, the same shapes
  the credit remover already recognises), and keep author name and address matching as it is.
  Regression test: a commit whose body says "install Claude Code" credits a person.
- **A typo reads as a new file.** `attribution_gap` returns `Untracked` for a path that is not in the
  index, not in `HEAD` and not on disk, so `file_credits` answers `"gap": "untracked"` for
  `does/not/exist.rs`. Add a `NotFound` gap (or an error in the MCP tool) so an agent can tell a typo
  from a file that hasn't been committed yet.
- **`file_timeline` doesn't refuse sensitive paths** the way `file_diff` does. It returns commit
  subjects only, never contents, so nothing leaks — but one rule for every tool that takes a path is
  easier to trust. Apply `validate::rel_path` + `ai::is_sensitive` to `file_timeline` and
  `file_credits` too.

### A simpler, beginner-friendly installer (Settings → Command line and MCP)

**Done (session 20, not released, not clicked through in the app):** one Set it up for me per tool with a
stepper; the check at the end (`extend_check_self`); sign-in as a step; Linux Node.js command per
distribution (`NodeHint`) with Copy and Check again; commands under Show what ran (open when a step
failed); plain-words header and a "What is MCP?" tip; everything else under a collapsed Advanced.
**Also done (session 20):** progress phases during an install (a `Channel` from `extend::install`); five common
servers (filesystem, Context7, Playwright, memory, sequential thinking — package names checked with
`npm view`) and one field per argument in Add a server; Open the file for OpenCode (`extend_open_config`,
existing files only, path chosen by the backend); `InstallReport.advice` for failures GitPilot recognises
(EACCES, no network, full disk, winget without Node, timeouts, a stale PATH, too old a Node).
**Left:** click it all through in the running app, on Linux and on Windows.

Today the page is built for someone who already knows what npm, MCP and stdio are. A beginner should be
able to get from "nothing installed" to "my agent can see my repositories" without reading a command.

- **One "Set it up for me" button per tool**, driving a stepper with plain-language steps and a state
  for each (waiting, working, done, needs you): Node.js (Windows) → install the tool → sign in → add
  GitPilot → check it works. Today the buttons appear one at a time and the user has to know what
  comes next.
- **Check that it works, at the end.** After Add GitPilot, start `gitpilot mcp`, run the handshake and
  `list_repositories`, and say it in words: "Claude Code can now see your 9 repositories."
- **Sign-in as a step.** A freshly installed Claude Code isn't signed in; offer the existing terminal
  launch of `claude auth login` right there instead of leaving it to be discovered.
- **Linux without Node:** detect the distribution and show the one command for it (pacman, apt, dnf)
  with a Copy button and a Check again button, instead of "use your distribution's package manager".
  GitPilot still does not run sudo itself.
- **Commands and output behind "Show details"**, the same pattern as errors' Technical details. They
  stay available — every step still says what ran — but they are not the first thing a beginner reads.
- **Plain words first.** A one-line "What is MCP?" tip (`settings.tips`), "GitPilot can answer your
  coding agent's questions about your repositories" rather than "stdio" and "JSON-RPC" in the
  description; failures say what to do next (npm `EACCES`, no network, winget missing), not only
  that it failed.
- **Progress for long installs**: the phase it's in ("Downloading Claude Code…") rather than a bare
  spinner for a minute.
- **Simpler layout**: when nothing is set up, the page is the setup card and nothing else. The server
  lists, config paths and Add a server move under a collapsed "Advanced".
- **Add a server without typing a command line**: a short list of common servers to pick from, and
  arguments entered one per field, which also fixes the whitespace split that makes an argument with a
  space impossible (Known issues #22).
- **OpenCode has no `mcp remove`**: replace the "delete its entry under mcp in that file" sentence with
  an Open the file button.

The four rules in CLAUDE.md for `extend.rs` stay as they are: a package manager with a fixed argument
vector, each tool's own `mcp add`, look where installers put things, and a report for every step.

## 0.8.9: look before you merge, and undo — **done**

The two items picked from "Safety and understanding" above (the user's choice, 2026-12-25):
- Merge and rebase preview: the commits, fast-forward or merge commit, files that will likely conflict
  (`git merge-tree --write-tree`, nothing touched), and what Git would refuse to start over.
- Undo the last pull, merge, rebase, cherry-pick or reset from the success message, after a confirmation,
  only while nothing has happened since, and always with a backup under Recover.

Still open from that list: guided bisect, a three-way conflict view, stash contents.

## 0.9.0: feature freeze, release candidate

No new features from here on. This release proves everything works for real:

- Check every half-verified feature against the real services:
  - GitHub sign-in, pull request review, issues, HTTPS sign-in
  - AI providers other than Claude Code
  - the Arch in-app update end to end
  - multiple windows, GPG signing, editors and merge tools
- A keyboard and screen-reader pass by hand.
- Copy diagnostics (version, OS, Git version, recent errors with secrets removed) for bug reports. **Done** (session 25)
- Export and import settings. **Done** (session 25)
- A user guide. **Done**: `docs/USER_GUIDE.md` (session 25)

**Needs you:**
- A Windows code-signing certificate, so SmartScreen stops warning.
- A GitHub OAuth app, so the browser sign-in is built in.
- One or more release-candidate builds (0.9.1, 0.9.2…) until there are no known serious bugs.

## 1.0.0: final

- Only bug fixes from the 0.9 releases.
- The settings file format and data folder are guaranteed stable from here on.
- Final docs (README, install guide, changelog) and the release.

After 1.0: only bug-fix releases (1.0.x). Anything new goes in a later plan.
