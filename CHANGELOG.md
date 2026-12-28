# Changelog

## 0.9.0 — not released yet

The release candidate for 1.0: no new features from here on, only the last pieces for using and
supporting GitPilot, and fixes.

### Added
- **Back up settings.** Settings → General → Back up settings exports your preferences to a file in
  Downloads, and imports them again, here or on another computer. Paired phones and computers,
  program paths and keys stay behind, and importing never unpairs anything.
- **Copy diagnostics.** Settings → About (or the command palette) copies a report for a bug report:
  GitPilot's and Git's versions, your system, a summary of your settings and the last errors shown.
  Passwords, tokens and your home folder are taken out, and it never holds a key, a file's content
  or a commit message.
- **A user guide** ([docs/USER_GUIDE.md](docs/USER_GUIDE.md)), linked from Settings → About and the
  command palette.

### Fixed
- **The merge preview missed staged changes.** Git won't make a merge commit while anything is
  staged, even a file the merge doesn't touch, so the preview said "No conflicts expected" and the
  merge then failed. It now lists those files and keeps Merge off. A fast-forward still goes ahead.
- **Undo could move the wrong branch.** It checked only the commit, so on another branch at the
  same commit it would have moved that branch back. It now undoes only on the branch the operation
  changed, and says so if you've switched.
- **The merge preview ignored your `merge.ff` setting.** With `merge.ff = false` it promised a
  fast-forward and let a staged file through, and Git then refused. With `merge.ff = only` it offered
  a merge commit Git won't make. It now reads `merge.ff` and the branch's `mergeOptions`, says what Git
  will really do, and keeps Merge off when Git would refuse.
- **Changing a setting could undo remote control.** Each window sent back its whole copy of the
  settings, including paired phones, so saving a theme could bring back a phone that had unpaired
  itself, or take back an "Always allow". Remote control's own state is now never taken from a window.
- **A later pre-release of the same version wasn't offered.** With pre-releases on, `0.8.6-1` was never
  offered `0.8.6-2`. Versions are now compared the way semver orders them.
- **Staging single lines could join two lines together.** In a file whose last line had no newline,
  staging only some of the lines added after it put two lines on one (`a` and `b` staged as `ab`).
  Unstaging or discarding the old last line did the same, in the index or in the file itself.
- **Staging or discarding part of a file could act on lines you never saw.** If an editor or a coding
  agent rewrote lines in place after the diff was shown, the hunk kept its `@@` line and the new
  content was staged or thrown away. Each hunk now carries a fingerprint of exactly what was shown,
  and anything else is refused with "modified since it was displayed".
- **Checking out a pull request could disturb another worktree.** When its branch was checked out in
  a second worktree, GitPilot moved the branch under that worktree's files, which then showed the
  pull request's new commits as undone. It now says where the branch is checked out instead.
- **The rebase preview missed untracked files in the way.** A rebase onto a branch that adds a file
  you have as an untracked file is refused by Git; the preview now lists it and keeps Rebase off.
- **Opening a document followed links.** A file in a cloned repository that is a link to somewhere else
  is no longer handed to another app.

## 0.8.9 — 2026-12-25

See what a merge or rebase will do before it runs, and undo it afterwards with one click.

### Merge and rebase preview

<img src="https://raw.githubusercontent.com/vinayakkam/gitpilot/v0.8.9/docs/media/0.8.9/merge-preview.jpg" alt="Merge feature/search into main: three commits come in from feature/search and main has two of its own, so Git makes a merge commit; the three commits are listed with their authors; one file, README.md, changed on both sides and will likely conflict" width="560">

- **The question says what will happen.** Merge and Rebase in Branches now list the commits that
  come in (or, for a rebase, the commits that get replayed), say whether it is a fast-forward or
  makes a merge commit, and count the files that change.
- **Files that will likely conflict are named first.** GitPilot merges the two branches in memory,
  without touching your files, and lists the files changed on both sides in ways Git can't combine.
  For a rebase that is the end result, so it says "may conflict". Needs Git 2.38 or newer; older
  Git says the check couldn't run rather than promising no conflicts.
- **It won't start what Git would refuse.** Uncommitted changes in files a merge would change, any
  uncommitted change before a rebase, branches with no shared history, or nothing to bring in at
  all: the preview says so and the Merge or Rebase button stays off.

<img src="https://raw.githubusercontent.com/vinayakkam/gitpilot/v0.8.9/docs/media/0.8.9/rebase-refused.jpg" alt="Rebase main onto feature/search: two commits are replayed on top of three, README.md may conflict, and Git won't start while src/session.ts has uncommitted changes, so the Rebase button is off" width="560">

### Undo the last operation

<img src="https://raw.githubusercontent.com/vinayakkam/gitpilot/v0.8.9/docs/media/0.8.9/undo-toast.jpg" alt="A message: Merged fix/login-timeout into main. Changed your mind? Undo puts main back where it was. With an Undo button" width="380">
<img src="https://raw.githubusercontent.com/vinayakkam/gitpilot/v0.8.9/docs/media/0.8.9/undo-confirm.jpg" alt="Undo the merge of fix/login-timeout? main goes back to where it was before; the 2 commits the merge brought in leave main and are still on the branch you merged; uncommitted changes in other files stay" width="440">

- **Undo, right in the message.** After a pull, merge, rebase, cherry-pick or reset, the message
  that says it worked has an Undo button. It shows even when success messages are turned off.
- **It asks first, and says what comes back**: "The 2 commits the merge brought in leave main;
  they're still on the branch you merged." If the branch matches its remote, it warns that the
  change may already be pushed, and that undoing it changes only this computer.
- **Your other work stays.** Undo moves the branch back the way `git reset --keep` does: changes
  in other files are kept, and if a file you changed since would be overwritten, it stops and
  says so. Undoing a hard reset also brings back the uncommitted work the reset discarded.
- **It only undoes the last thing.** If you've committed or done something else since, Undo refuses
  rather than throw that away too, and points you to Branches → Recover.
- **Undo can be undone.** Where the branch was before the operation, and where it was before the
  undo, are both saved under Branches → Recover. A pull that was already up to date leaves nothing
  behind there.

### Checks
- Rust: 413 unit tests, 99 integration tests (13 new, on real temporary repositories: previews,
  undoing merges, rebases and every kind of reset, refusing when the branch moved or a file would
  be overwritten). Frontend: 365 tests (16 new). Typecheck, lint, `cargo fmt`, clippy clean.
- Run in the real interface against GitPilot's real git code on a demo repository: merge preview
  with a conflict, a clean merge, Undo, a refused rebase, and a hard reset with uncommitted work
  undone. Not yet clicked through in the installed desktop app.

## 0.8.8 — 2026-12-24

Token burner does things now: say what you want, and a pointer does it with GitPilot's own buttons.

### Token burner: say what to do
- **Type it, and watch it happen.** "Create a branch called login fix, stage everything and commit
  with message Fix the login" becomes a list of steps, and a pointer flies to each button and
  presses it while you watch. Open it from Files → Live, the command palette, or Ctrl+Shift+Space.
  It comes with token burner mode (Settings → General).
- **It asks before a commit, a pull or a push**, showing what is about to happen, with the pointer
  waiting on the button. If the files, the message or the branch change while it waits, your yes no
  longer counts and it asks you to start again.
- **You're always in charge.** Click or type anywhere else and it pauses until you press Continue.
  Press Escape twice to stop. Say something new to change course, or "then push" to add to the list.
- **Some things it never does**: discard, delete, reset, rebase or force-push. There is no step for
  them, whoever asks. When GitPilot shows one of its own questions, Token burner leaves it to you.
- **Everyday instructions cost no tokens.** They are read on your computer. Anything else goes to
  your AI provider only if you have AI help on, with your instruction and the names of your
  branches and changed files (never their contents, and not files that look like keys or `.env`).
- **Talk instead of typing (Windows).** The microphone button opens Windows voice typing.

### Fixed
- **Switching branches from the toolbar with uncommitted changes did nothing.** The question about
  what to do with your changes closed together with the menu before you could see it.
- **The Live tab counted another repository's changes** when you switched repository, reset or
  resumed while it was still reading the last one.
- **The Live tab missed a change you undid and then made again.**
- The Live tab shows hours and days instead of hundreds of minutes, and 1M instead of 1000k.

## 0.8.7 — 2026-12-18

More fun mode, and a token burner that knows which model is writing.

### Token burner: who is writing, and with which model
- **Claude Code sessions and their subagents are named, with their model.** Files' Live tab reads
  Claude Code's own session records, so two subagents working at once show as two writers
  ("Writes the web page · Sonnet 5.5", "Writes the Python files · Haiku 5.5") under the session
  that started them, each with its own colour and badge.
- **Each change is credited to whoever wrote that file**: the session or subagent whose own write
  named it in the last two minutes. Before, GitPilot could only say which agent was running in the
  folder. Nothing from the conversation is read into GitPilot: no prompts, no replies, no file
  contents, only the model, the subagent's short description and the files it wrote.
- **One file at a time, all the way through.** Live types each changed file out to its last line,
  following the cursor down the file, before it moves on. Files that changed meanwhile wait their
  turn, marked "next", and playback speeds up when several are waiting. Before, it stopped
  halfway once the file was a few seconds old and jumped to whichever file changed last.
- **You can scroll while it types.** The code pane follows the cursor down the file. Scroll it
  yourself and it stays where you put it, with a Follow the cursor button to pick the agent up
  again. The panel also stays inside the window now; before, a long file ran off the bottom edge.
- **Late records still count.** Claude Code sometimes records a write a moment after the file
  changes. GitPilot looks again shortly afterwards and moves that change, and its tokens, from
  "You" to the subagent that wrote it.
- **Burn rate**: tokens a minute, and a sparkline of the last five minutes. The flame grows and
  flickers faster as the rate climbs.
- **Tokens per agent** on each agent's chip, and yours on a chip of your own.
- **Activity**: a running list of who wrote how many lines into which file, and when. Click one to
  open that file.
- **Pause and Reset.** Pause stops counting; what changes while paused is not counted when you
  resume. Reset starts again from zero.

### Fun mode: three new scenes
- **New branch: take the exit.** Steer a car off the highway onto a new road, paved behind you,
  under a sign with your branch's name. Main's traffic keeps going. If it fails, the car spins out
  and knocks over the cones.
- **Create tag: raise the flag** with the tag's name up a flagpole, with fireworks. If it fails,
  the flag flutters back down.
- **Stash files: pack the box** and slide it up a ramp onto the shelf beside your other stashes.
  If it fails, the box tips and the papers fly out.
- **Milestones**: your 10th, 25th, 50th, 100th… of anything ends with fireworks over the whole
  scene.

## 0.8.6 — 2026-12-17

Coding agents, set up and watched from GitPilot: installing them without Node.js on Linux, adding
their MCP servers from cards, and a Live view in Files that shows which agent is writing what, line
by line. It also carries everything from the 0.8.6-1 pre-release (at the end).

### Setting up a coding agent, for someone who has never done it
- **Settings → Command line and MCP is one button per tool.** Set it up for me installs Claude Code
  or OpenCode, connects GitPilot to it and checks the connection, with each step in plain words and
  a tick, a spinner or a cross beside it. The commands are still there, under Show what ran, and
  open by themselves when a step fails.
- **It checks that it works.** The last step starts GitPilot the way the agent will and asks it for
  your repositories: "It answered, and can see your 9 repositories."
- **Signing in to Claude is a step**, with a Sign in button, instead of something to find out about
  later.
- **Node.js is no longer needed on Linux** (see "Installing on Linux without Node.js" below).
- **Long installs say what they're doing** ("Downloading and installing Claude Code with npm… this
  usually takes a minute or two") instead of a spinner on its own.
- **A failure GitPilot recognises says what to do next**: npm not allowed to write its global folder,
  no internet, a full disk, a timeout, a program the running GitPilot can't see yet, too old a Node.js.
- **Add a server starts from a short list** (files in a folder, library docs, a web browser, memory,
  step-by-step thinking) and takes **one argument per field**, so a folder with a space in its name
  works now.
- **OpenCode's configuration file opens from GitPilot**, since OpenCode has no command for removing
  a server.
- The servers each tool knows, Add a server and GitPilot's own tools are under Advanced.

### Installing on Linux without Node.js
- **Set it up for me no longer needs Node.js on Linux.** GitPilot downloads Claude Code from
  `downloads.claude.ai` and OpenCode from the npm registry itself, checks each download against the
  checksum its maker published (SHA-256 and SHA-512), and installs it in your home folder
  (`~/.local/bin` and `~/.opencode/bin`, where the official installers put them). No shell script,
  no sudo, nothing outside your home folder. A download that doesn't match is deleted, never run.
  Install with npm instead is still one click away when npm is there.

### Adding MCP servers
- **Servers are cards.** Pick one and it asks only for what it needs: a folder (with a folder
  picker), or a token. The program and its arguments are behind Custom server.
- **Remote servers and environment variables.** Custom server takes a program with environment
  variables, or an `https://` address with headers (plain `http://` only for this computer). A value
  marked secret is hidden in every command GitPilot shows and reports. New card: GitHub, with your
  personal access token.
- **Several tools at once.** Tick Claude Code and OpenCode, press Install once, and read one line
  per tool. A tool that isn't installed, or already has the server, can't be ticked.
- **The commands are behind Show commands** instead of always on screen.
- **A commented OpenCode config lists its servers.** `opencode.jsonc` is read as well as
  `opencode.json`, comments and trailing commas allowed.

### Files
- **Folders say when something inside them changed**, with how many files, without opening them,
  and changed file names take their change's colour beside the letter.
- **A Changed view** lists every changed file in its folders, deleted files included.
- **PDFs, pictures, office documents and media open in their own app** (your PDF reader, image
  viewer…) from Files, Changes and History; code still opens in your editor. Only those types:
  GitPilot never opens a script or a program this way.

### Antigravity
- **Open in editor opens the project in Antigravity IDE again.** Since Antigravity 2 the program
  called Antigravity is Google's agent app, which can't open a folder from another program, and
  GitPilot was handing the project to it. GitPilot now looks for Antigravity IDE and skips the
  agent app; when only the agent app is installed it says to install Antigravity IDE.

### Token burner, now in Files
- **No more pop-up: with token burner mode on, Files has a Live tab**, and shows it whenever no file
  is picked. It follows your working tree while a coding agent edits it, file by file.
- **It says which agent is writing.** GitPilot reads the process list for coding agents running in
  the repository (Claude Code, OpenCode, Codex, Gemini CLI, GitHub Copilot CLI, Qwen Code, Cursor
  Agent, Antigravity, Aider) and shows each one like a collaborator in a shared spreadsheet: its
  own colour, an avatar, what it is writing and since when. Two sessions in different folders are
  two collaborators. With no agent running, a change is yours.
- **Line by line, under the writer's cursor.** New lines are typed out one at a time beneath a
  cursor flagged with the agent's name, and each keeps a bar in its writer's colour. The tree marks
  the files (and folders) being written with the writer's avatar.
- **Replay the last commit** is still there, as the second mode of the Live tab.
- It only reads. The process list gives names and start times; no command line leaves the backend.

### From the 0.8.6-1 pre-release
- **A commit that only talks about an agent is no longer credited to it.** Only credit lines
  (`Co-authored-by:`, `Generated with …`) and the author's own name and address count, in Files →
  Who wrote it and in the MCP server's `file_credits`.
- **A path that isn't there says "No such file"** instead of "Not committed yet".
- **Every MCP tool that takes a file refuses sensitive files** (`.env`, keys) and paths outside the
  repository.

## 0.8.6-1 — 2026-12-10 (pre-release)

The first fixes from using `gitpilot mcp` from a real coding agent. A pre-release: it is never
offered as an in-app update unless Settings → Updates → pre-releases is on, and then as a download.
The simpler, beginner-friendly setup page planned for 0.8.6 is not in this one yet.

### Who wrote it
- **A commit that talks about an agent is no longer credited to it.** Agent credit came from the
  product's name anywhere in the message, so "install Claude Code" or "fix the Copilot parser"
  made a person's commit an agent's. Now only credit lines count (`Co-authored-by:`,
  `Generated with …`), as well as the author's name and address. Repositories that write about
  these tools — GitPilot's own among them — read correctly again, in Files → Who wrote it and in
  the MCP server's `file_credits`.
- **A path that isn't there says so** ("No such file") instead of "Not committed yet", so a typo
  no longer looks like a brand-new file.

### GitPilot as an MCP server
- **One rule for every tool that takes a file:** `file_timeline` and `file_credits` now refuse
  sensitive files (`.env`, keys) and paths outside the repository, as `file_diff` already did.

### Releases
- Tags with a pre-release part (`v0.8.6-1`) are published as GitHub pre-releases, so the updater,
  which only reads the newest full release, never offers them. The Arch package names such a
  version `0.8.6_1`, since pacman's versions can't hold a hyphen.

## 0.8.5 — 2026-12-09

### Setting the coding tools up, for real
- **Settings → Command line and MCP now does what it showed.** Install Claude Code or OpenCode
  with npm, for your user — Node.js first, with winget, on Windows — and add or remove the MCP
  servers either tool talks to. Every button shows the exact command before it runs and what
  came back afterwards, failures included, so a half-finished install says which half.
- **Each tool is told about a server by its own command** (`claude mcp add-json … --scope user`,
  `opencode mcp add … --global -- …`). GitPilot reads the tools' configuration files to list what
  is there and never writes to them. Both command shapes were run against the installed tools
  (Claude Code 2.1, OpenCode 2.2) before this release, not only read from their documentation.
- **A name already in use is refused** instead of replaced: OpenCode's own `mcp add` quietly
  overwrites a server of the same name, and that server is somebody's work.
- **OpenCode servers can't be removed from GitPilot**, because OpenCode has no command for it and
  GitPilot doesn't edit its file. The page says where to remove one by hand.
- **OpenCode servers kept straight under `mcp`** (the older layout, still common) are listed now,
  as well as the `mcp.servers` layout OpenCode 2.2 writes.

### GitPilot as an MCP server
- **`gitpilot mcp`** answers a coding agent over stdio: no window opens and nothing listens on a
  port. Add GitPilot registers it with Claude Code or OpenCode in one click. Six tools, all
  read-only: the repositories GitPilot knows, what is changed in one, a file's diff, recent
  commits, a file's history across renames, and who a file's commits credit. A repository is
  named by its id or its name, through the same registry the app uses. Sensitive files (`.env`,
  keys) are refused, answers are capped in size, and the keychain is never touched.
- The AppImage registers its own file rather than the mount it runs from, which disappears when
  the app closes.

### Fixes
- **npm 12 skips install scripts on global installs**, which left both tools installed but
  unable to run. GitPilot names the one package it is installing in `--allow-scripts` (older npm
  ignores the flag), and the step that checks the tool runs now fails when it doesn't answer instead
  of reporting the install as done.
- On Windows the tool's own `.exe` is run rather than npm's `.cmd` shim, so an MCP server's JSON
  is never re-read by `cmd.exe`.

## 0.8.3 — 2026-12-08

### Setting the coding tools up: everything but the doing
- **The whole feature is here, switched off.** GitPilot can install Claude Code and OpenCode,
  install Node.js first on Windows, and tell either tool about an MCP server — and in this
  release none of it runs. One constant turns it on, and that is 0.8.5. It is merged rather
  than left on a branch so there is one implementation, tested and read by everybody, instead
  of a copy going stale somewhere.
- **The page says so, and shows the work.** Settings → Command line and MCP reports which tools
  are on this machine and at what version, where each keeps its MCP servers and which are
  registered (GitPilot's own marked), and the exact command each step would run — including for
  a server you describe yourself. The buttons appear in 0.8.5; the plan is here now.

### Fixes
- **Initials are read by letter, not by byte.** A name starting with an emoji or an astral
  character showed half a character — a replacement square — in the round mark on each timeline
  row.
- **The page asks the build which platform it is on**, instead of reading the webview's user
  agent, when it says how Node.js would be installed.
- Seven more tests against real temporary repositories: one person who has committed under two
  spellings (and under GitHub's noreply address with and without its number) counted once, files
  and folders whose names have spaces or are written in another script, a file renamed twice and
  followed all the way back, a file deleted and written again, and a commit whose whole message
  is a credit line being flagged but never emptied.

## 0.8.2 — 2026-12-08

### Graph is gone
- **The Graph view has been removed.** It was drawn three times — lanes, then a tree, then a
  rebuilt tree — and none of them earned the place they took up: the tree was a picture of
  something that is not shaped like a tree, and turned back into lanes it was History with the
  rows on their side. The view, its layout (`src/lib/tree.ts`) and its colours are deleted, and
  the sidebar is one section shorter. **History still draws its lanes** down the side of the
  list, which is the part of it that was ever useful.

### Pre-releases, and moving between versions
- **Pre-releases, if you ask for them.** Settings → Updates has a switch. Off, GitPilot sees
  exactly what it always saw: the newest full release. On, a beta counts as something worth
  telling you about — offered in the sidebar like any other version, and turned down the same
  way. A pre-release is handed to you as the file for the way this copy was installed; it is
  never installed in place, because being early is a decision you make each time.
- **Earlier versions is now Other versions**, and it goes both ways: every published version,
  with the newer ones marked and labelled Upgrade rather than Go back to this.
- Versions are compared properly at last: 0.8.12 is newer than 0.8.9, and `0.9.0-beta.1` comes
  before `0.9.0` rather than after it.

### Command line and MCP (still the framework; 0.8.5 does it)
- **It is about your tools now, not GitPilot's own command.** The page reports whether Claude
  Code and OpenCode are on this machine and which versions, what GitPilot would run to install
  either of them (`npm install -g …`, with a fixed argument vector — never a script piped into
  a shell), and where each keeps its MCP servers.
- **It reads what each tool already has.** The servers registered with Claude Code and OpenCode
  are listed, read from their own configuration files, with GitPilot's own entry marked when it
  is there.
- **Ask for a server and see the command first.** Type the name and what starts it, and GitPilot
  shows the exact command it would run — through each tool's own `mcp add`, never by GitPilot
  rewriting somebody's configuration file. The name and the arguments are checked before they
  are shown, let alone run.
- **GitPilot as an MCP server** is part of the plan: the six read-only things an agent could ask
  it about a repository are listed, so what it would expose is on the screen before it exists.
- Still: nothing on that page installs or writes anything, and a test holds it to that.

## 0.8.1 — 2026-12-08

### Files
- **“Who wrote it” no longer fails on perfectly ordinary files.** A file that had never been
  committed, a binary file, a submodule, an empty file, a file Git is tracking that isn't on
  disk any more, or any file at all in a repository with no commits yet: every one of them used
  to come back as `fatal: no such path … in HEAD` in a red box, which said GitPilot was broken
  when in fact the question doesn't apply. Each now says which of those it is, in a sentence.
- **The file tree is roomier, and quieter.** Taller rows with the selected one rounded rather
  than edge to edge, softer indent guides, Home and End, left arrow to step out to the folder
  above, Collapse every folder, and “Who wrote it” and Copy name on the right-click menu. Gone:
  the Open-in-editor button that sat on every row (double-click and the menu already did it), a
  file size against every name, and the counter along the bottom — a tree should show you the
  shape of a project, not a table of numbers. The size shows for the row you are on. The filter
  hides folders with nothing matching inside them instead of leaving empty folders standing.
- **One person is one person.** Somebody who has committed as both `Vinayak Kamath` and
  `vinayakkam` was counted as two people with two separate shares. Commits are now grouped by
  who the address belongs to rather than by the name typed beside it — case ignored, a `+tag`
  suffix ignored, and GitHub's `1234567+login@users.noreply.github.com` understood as that login
  — and the name shown is the one you chose for people to read. Git's own `.mailmap` is applied
  first, so two genuinely different addresses can still be mapped together the standard way.
- **A file's header says where it is.** The name, then the folders above it as crumbs, instead of
  one long path in a monospaced line.

### A file, commit by commit
- **Rebuilt as a timeline.** A spine down the left with a mark per commit, grouped under Today,
  Yesterday, Earlier this week and then by month; each row has the author's initials, the time,
  the short hash and a bar showing how big that change was next to the biggest change in the
  list. Renames read as “was <old name>” under the subject rather than an arrow in the margin.
- **The split is draggable.** The timeline and the diff under it can be sized to whichever one
  you are reading, and the size is remembered.
- **It adapts to the width it has.** In a narrow pane the hash, then the author mark, then the
  time step aside; the subject is never the column that disappears.

### Graph, again
- **It is a tree now.** The previous drawing shared out angles without nesting them, so the trunk
  shuffled sideways a little at every branch and, fifty commits later, was lying across the page.
  The layout is new: every commit owns a wedge and hands its children wedges inside it — so limbs
  cannot cross, as geometry rather than as luck — the commit carrying the most work keeps the
  middle of the wedge, so a run of work is a straight limb, and a branch eases out of the limb it
  leaves over its first few commits instead of jumping sideways.
- **It spends its space where something happened.** A commit in a quiet run is a short step and a
  commit where a branch left, came back, or got a name is a full one, so a history that is mostly
  a straight line is a tree rather than a four-thousand-pixel flagpole.
- **Wood, not wire.** Each limb is one tapering shape drawn through its commits — thick where
  the work is, thinning to a twig — rather than a chain of strokes of one width with a kink at
  every commit. Bark for the trunk, leaves at every branch tip in that branch's colour, a ground
  shadow under the root, and a gentle lean that is the same every time you open the same
  repository. Clicking a commit lights up the path it grew along and dims the rest.
- **It opens on the whole tree** rather than a crop of its crown, and the drawing grows with the
  repository — more spacing *and* thicker wood together — so a thousand commits read at the zoom
  that fits them. A big tree is sampled more coarsely so moving around it stays smooth.
- **Still marked WIP.** The shape is sound now, but it has not been lived with on a real
  repository of a few thousand commits, and labels can still be pushed a long way from the commit
  they belong to.

### Taking the agent credits back out
- **Remove agent credits.** GitPilot could already tell you that an agent is credited for part of
  a file; this is how you change your mind about saying so. It finds the commits whose messages
  carry a `Co-Authored-By` for a coding agent or a “Generated with …” line, shows you exactly
  which lines would go, and takes them out. From History's toolbar, or from Who wrote it.
- **Only the credit goes.** The changes, the author, the dates and every other trailer stay as
  they were — `Signed-off-by` included, because that is a statement of responsibility rather than
  a credit. A commit whose whole message is the credit is left alone rather than emptied.
- **It is history rewriting, and is treated as such.** The branch is backed up first (Branches →
  Recover), the working tree has to be clean, merges are refused, and commits that are already
  pushed need a second yes.

### Appearance
- **Arrange the sidebar.** Settings → Appearance now lists the sections: hide the ones you don't
  use, move them up and down, and turn the group headings and the changed-file count on or off.
  Hiding a section doesn't take it away — its Ctrl+number shortcut and Go to… still reach it, and
  the section you are looking at is never hidden out from under you.

### Coming in 0.8.5
- **Command line and MCP**, a new Settings page. A `gitpilot` command for the terminal, and
  GitPilot registered as an MCP server with Claude Code and OpenCode so an assistant can ask it
  what changed. Nothing is installed yet and the page changes nothing — but what it shows is real:
  GitPilot has looked at this machine to work out where each piece would go, whether your PATH
  would even find it, and which files installing it would touch. That is the half worth seeing
  before anything is written.

## 0.8.0 — 2026-12-08

### Remote control: nothing happens on your computer without being asked
- **A switch per command, per device.** Remote control is for when you are not at the desk, so
  every kind of command is its own switch on every device: see repositories, see changes, stage,
  fetch, commit, pull, push. A phone you trust can be allowed all seven and never interrupt you
  again; a phone you lent someone can be cut back to the repository list and nothing else.
- **Risky commands ask.** The four that cannot lose work start on; commit, pull and push start
  off, and the first time one is used GitPilot asks on the computer itself: allow once, always
  allow, or no. Nobody at the computer means no, after thirty seconds. Turning off one of the
  other four is an answer you have already given, so it is refused on the spot rather than
  waiting for a dialog nobody is there to answer.
- **An activity log.** Every command a remote device ran, with the repository and whether it
  worked. It records the command name, the repository name and the outcome — never a commit
  message, a file path or anything out of a diff. The last 500 entries are kept, and Clear
  empties it.
- **A rate limit.** Sixty commands a minute per device, and twenty of those may change something.
  A device that goes haywire — or a stolen key being hammered — cannot keep a repository busy.
- **A lost reply can no longer commit twice.** If a reply went missing, the phone had no way to
  know whether the commit had happened, and tapping again would have made a second one. Each
  device's recent answers are now remembered for three minutes, so a repeat of the same message
  gets the same answer back instead of doing the work again, and the phone app re-sends the
  identical message after fifteen seconds rather than sitting silent.
- **A written threat model.** `docs/REMOTE_CONTROL.md` now says plainly what a hostile relay can
  and cannot do, what happens if a phone is stolen, and what GitPilot does not protect you from.

### Drive one computer from another
- **Remote computers.** The same pairing that works for a phone now works between two copies of
  GitPilot: a new Remote computers section lists the other machine's repositories, its changes and
  its recent commits, and can stage, unstage, fetch, pull, push and commit there. Pair by copying
  one code — still no account, no token, and the relay only ever sees sealed bytes it cannot read.
- A computer is allowed no more than a phone: the same permissions, the same asking, the same log.

### Seeing the shape of the work
- **Graph is a tree now — and still being worked on.** It is marked WIP in the sidebar and says so
  at the top of the view: on a history with many branches alive at once the limbs can still cross,
  and the shape is likely to keep changing between releases.
- **What it draws.** Not parallel lanes with one commit per row — that is what History
  already is. The first commit is the root, the trunk carries the bulk of the history, and every
  branch leaves it at an angle, thins as it goes, and either ends in a tip with its name on it or
  curves back in at a merge. Limb thickness is how much work hangs off it, so where the effort
  went is visible before you read a word. Hover a commit to see what it is, click it to see what
  it changed.

### Who wrote this
- **An attribution check, in Files.** Pick a file and "Who wrote it" says how much of it comes
  from a commit that credits an agent, broken down by who, with lines and commits. Claude Code,
  Claude, Copilot, Cursor, Codex, Devin, Gemini, Aider, OpenHands, Windsurf and Antigravity are
  recognised by name; anything else that signs itself `[bot]` counts as one. It reads the
  commits, not the code — a trailer, a "Generated with" line, a bot address — and says plainly
  when nothing in the history credits an agent, because that is the honest answer to the question
  as asked.

### Going back, and saying no
- **Earlier versions.** If a release is worse for you, Settings → Updates lists what has been
  published and hands over the one file that matches how this copy was installed. It downloads
  through your browser and installs nothing: putting an older build over a newer one is the
  installer's job.
- **Stay on this version.** Turn down an update and that one version is never brought up again,
  while the next release still is. Settings says which one you turned down and can take it back.

### A file explorer, and every file's story
- **Files.** The repository as a folder of files rather than a list of changes. Each entry says
  what Git thinks of it — its change where there is one, otherwise untracked or ignored — and any
  file or folder can be opened in your editor. One folder is read at a time, so a repository with
  a hundred thousand files opens as fast as a small one.
- **A file's whole history.** Pick a file and every commit that ever touched it appears, newest
  first, with what that commit did to it, the lines added and removed, and the diff. Renames are
  followed, and each row shows the name the file had at the time.

### See the shape of your repository
- **Graph.** Every commit as a dot on its lane, the lines between them the parent links, and refs
  marked where they point — so a merge, a long-lived branch or a tangle of feature branches is
  something you can look at instead of reconstructing from a list. Zoom out to take in a release's
  worth of work; pick a dot to see that commit's message and files beside it.

### Also
- **An icon per file format.** Every entry in Files has its own icon and its own hue — code,
  markup, styles, data, documents, pictures, media, archives, configuration — with whole names
  beating extensions, so `package.json` is a manifest rather than "some JSON".
- **Every editor you have installed.** JetBrains IDEs had no Windows locations at all, so an
  IntelliJ or a PyCharm installed by Toolbox simply was not found. Windsurf, Trae, VS Code
  Insiders, CLion, GoLand, PhpStorm, RubyMine, Rider, Android Studio, Notepad++, Emacs, Geany and
  Antigravity are all recognised now, and a choice whose editor has been uninstalled is marked
  "not found" rather than quietly reading as Automatic.
- **Token burner mode (optional).** Watch an agent write your last commit out again, line by
  line, with a counter of the tokens it isn't spending. Nothing is called and nothing changes.
  Kashish thought this is fun.

## 0.7.3 — 2026-11-18

### Remote control: faster, and a proper mobile design
- **The repository list was slow to arrive.** The computer looked for the git executable once per
  repository and then asked each one in turn; it now resolves git once and asks them all at the same
  time, so the list costs about as long as the slowest repository instead of all of them added up.
  Opening a repository asked git for the same status twice; now once.
- **Your taps are noticed sooner.** The computer checked for commands every three seconds. For a
  short while after each one it now checks about every half second, which is when you are most
  likely to tap again.
- **The phone app has been redesigned.** Icons rather than ASCII arrows, repositories as cards with
  their branch and what's waiting to pull or push, files grouped into staged and not staged with
  Stage all / Unstage all, filenames shown above their folder, and the commit box pinned within
  thumb reach. It also shows the last list the moment it opens instead of a blank wait.
  *(Already live — reload the page.)*

## 0.7.2 — 2026-11-17

### Remote control, fixed
- **The phone app kept refreshing itself.** The repository list flickered, never settled, and the
  working bar span for ever. Recording the computer's name restarted the whole screen, which fetched
  again, which recorded the name… Fixed, and taps that land during a background refresh now wait
  their turn instead of being dropped in silence. *(Already live — just reload the page.)*
- **The phone stopped reconnecting after a while.** Replays were caught with a counter that both
  ends had to keep for ever, so clearing the site's data — or reinstalling GitPilot, or restoring its
  settings — made every later message look like a replay, permanently. Replays are now caught by each
  message's nonce within the five-minute window it could be accepted in at all, so there is nothing
  left to lose. *(The phone half is already live.)*
- **Remote control could stop listening until GitPilot was restarted.** If the listening loop ever
  ended unexpectedly it left a flag set that stopped any new one from starting.
- **Forgetting a computer on the phone now tells it so.** The phone disappears from
  Settings → Remote control on that computer and its key is thrown away, instead of sitting there
  looking paired. A phone can only ever unpair itself.

## 0.7.1 — 2026-11-17

### Remote control: pairing that lasts, and several computers
- **Pair once.** A pairing used to stop working whenever the computer had been off for an hour, because
  the relay keeps its channels in memory and forgets them. Both ends now work out their channel from
  the pairing key itself, so either can put it back and the phone never has to scan a new code.
- **Several computers in one app.** Scan a code from another computer and it joins the list instead of
  replacing the first. The phone's toolbar switches between them, each with its own name.
- **A green dot** next to the computer's name shows whether GitPilot is actually running there, so you
  know before you tap rather than waiting for a command to time out.
- **The phone app feels alive.** Roomier layout, real headings, placeholder rows while the first answer
  is on its way, and a quiet refresh every twenty seconds so what you're looking at keeps up.

Phones paired with 0.7.0 keep working and move over by themselves — nothing to do.

## 0.7.0 — 2026-11-17

### Remote control from your phone
Pair your phone with a QR code and use GitPilot from anywhere — from college, on the bus, with your
computer sitting at home. Turn it on in **Settings → Remote control**; it is off until you do.

- **Pairing is a QR code.** GitPilot shows one, you point your phone's normal camera at it, and
  that's the whole setup. **No account, no token, no password anywhere in the feature.**
- **From the phone:** your repositories with their branch and what's waiting to pull or push; one
  repository's changed files and recent commits; stage and unstage; commit; fetch; pull; and push
  after a confirmation tap.
- **It cannot** force push, discard your work, change settings, or touch a repository you haven't
  opened in GitPilot. Files that look like keys or `.env` are never sent.
- **Nothing readable leaves your devices.** Messages are sealed with a key made on your computer
  that only travels in the QR code. The small relay that carries them sees ciphertext and routing
  numbers, nothing else — and replays and stale messages are refused.
- **Install it as an app.** The phone app offers to install itself to your home screen, and opens
  without a connection.
- Works from any network, with no port forwarding and nothing opened on your router: both sides
  only make outgoing connections.

See [docs/REMOTE_CONTROL.md](docs/REMOTE_CONTROL.md) for how it works and what it refuses to do.

### Fixed
- **Switching repository no longer breaks History.** Opening another repository while a commit was
  selected asked the new repository for the old one's commit, showing `fatal: bad object …`, and the
  error stayed on screen afterwards.

## 0.6.1 — 2026-11-14

### Fun mode, rebuilt
Turn it on in Settings → General → Fun. Every scene is now a small animated world that follows your theme, and it **shows what really happened**: the Git operation runs when you finish the task, and the scene waits for the result.

- **Pull:** haul the rope and the crate of new commits rises out of the remote; the commits drop onto your branch. If the pull fails, **the rope snaps**, the crate falls back and you land on your back.
- **Push:** the car is heavy. It **creeps up the hill** after your hand, wheels turning, while you walk behind it. Let go early and it rolls back down and knocks you over. If the remote rejects the push, the car rolls all the way back.
- **Fetch:** pull the ball back (you see where it will land) and **let go to throw it**. The dog chases it; reach the kennel and it comes back with the news, fall short and it just brings the ball back. If the fetch fails, the dog trips and the news blows away.
- **Commit:** the page shows your commit summary. Bring the stamp down for **COMMITTED**; if the commit fails it smudges **FAILED** and the stamp tips over.
- Shows how many commits you're pulling or pushing, counts your scenes ("your 5th push in fun mode"), and respects reduced motion. **Just pull** / **Just push** / … still skips the scene.

## 0.6.0 — 2026-11-12

### Pull requests: working with others
- **Comment on a line.** In a pull request's Files tab, click a line number to write a comment right under that line. Removed lines can be commented on too.
- **Suggest a change.** While commenting on a line, **Suggest a change** starts a suggestion from the line's text. Edit it, post it, and the author can commit it on GitHub. Suggestions in comments are labelled **Suggested change**.
- **Reply to comments.** Replies now appear under the comment they answer. **Reply** works in the Files tab and in the conversation.
- **Ready for review.** Drafts have a **Ready for review** button.
- **Reviewers and labels.** A new panel shows who is asked to review and the labels on the pull request. **Ask for a review** picks people from the repository, and **Edit labels** adds or removes labels.
- **Re-run failed checks.** When checks failed, **Re-run failed checks** runs the failed GitHub Actions jobs again. Checks from other services are re-run where they ran.

### Background fetch
- **Remotes that need a password.** If the remote asks for a sign-in, background fetch now tells you once instead of failing silently. **Fetch now** runs a normal fetch, where you can sign in.
- **Desktop notifications** (Settings → General → Notifications, off by default). New commits and pull request news also appear as desktop notifications while GitPilot isn't in front.

### A fresher look
- **Easier to read.** Secondary text is darker in light mode and lighter in dark mode, so it's readable everywhere. Panels and borders stand apart more clearly.
- **Sidebar.** Sections are grouped under Workspace, Collaborate and Help, and the open section stands out more. Keyboard shortcuts are unchanged.
- **Toolbar.** A little taller, with the sync state first: "Diverged ↑2 ↓1 with origin/main · fetched 5 minutes ago".
- **Pull request window.** Reviewers and labels have their own panel, and comments, replies and suggestions sit under their lines.

### Fun mode
Turn it on in Settings → General → Fun. Then:
- **Pull:** haul a rope all the way down.
- **Push:** push a car up the hill to the remote.
- **Fetch:** throw the ball, and the dog fetches it.
- **Commit:** bring the rubber stamp down on the page.

Drag with the mouse, or use the arrow keys. A **Just pull** / **Just push** / … button always skips the scene.

## 0.5.1 — 2026-10-29

### Background fetch
- **Every minute by default**, and as often as every 15 or 30 seconds (Settings → General → Fetch in the background). If you turned background fetch off in 0.5.0, it stays off.
- **Pull request news.** When you're signed in to GitHub, background fetch also tells you when your branch's pull request passes or fails its checks, is approved, or gets change requests. GitHub is asked at most once a minute.

### Pull requests
- **Line comments on the diff.** In a pull request's Files tab, review comments appear under the line they're about. Comments on lines that have since changed stay in the conversation.
- **Long discussions.** Pull requests with more than 100 comments, reviews or line comments now show all of them (up to 1,000 of each).

### History and Recover
- **File or folder in advanced search.** The sliders button next to History's search has a **File or folder** box, so you can see only the commits that touched `src/` or one file, combined with text and date filters.
- **One Recover list.** Branches → Recover now shows GitPilot's backups (from resets, commit edits and force-deleted branches) together with the repository's earlier states, newest first. **Restore**, **Create branch** and **Delete** work as before; the separate Backups list is gone.

### Fixed
- Closing a dialog puts keyboard focus back where it was.

## 0.5.0 — 2026-10-28

### Updates on Arch and CachyOS
- **GitPilot installed with pacman now updates itself**, like on Windows: **Update now** downloads the signed Arch package of the new release, checks its signature and installs it with pacman. You're asked for your password once (polkit). Updating from 0.4.5 to 0.5.0 is the last time you need `pacman -U` by hand.

### Pull requests and issues
- **Review pull requests in GitPilot.** **Review** on a pull request shows its changed files with diffs, the conversation (description, comments, reviews and line comments) and its checks with links to their logs. **Comment**, **Approve** or **Request changes** from there.
- **Merge on GitHub.** Choose merge, squash or rebase and confirm. GitPilot merges only the commits you looked at: if someone pushed since, GitHub refuses. After merging, **Delete branch** removes the pull request's branch on GitHub.
- **Explain a pull request with AI.** **Explain** in the review window describes the whole pull request in plain language.
- **Issues.** Pull requests has an **Issues** tab: search open issues, open a new one, and **Start work** creates a branch like `123-short-title` from the default branch. A pull request from that branch starts with “Fixes #123”.
- **Git over HTTPS with your GitHub sign-in.** Cloning, fetching, pulling and pushing `https://github.com` repositories now use your GitHub sign-in, so private repositories work without a credential manager. Turn it off in Settings → GitHub → Git over HTTPS. SSH addresses and other hosts are unchanged.

### Getting work back
- **Recover.** Branches → **Recover** lists everywhere your repository has been recently (commits, resets, rebases, branch switches) in plain language and marks commits that are no longer on any branch. **Create branch here** brings lost work back; **Reset current branch here** backs up first. History's commit menu has **Show earlier states…**.
- **Force-deleted branches are backed up.** Deleting a branch that isn't merged keeps its last commit under Backups, where **Create branch from this backup** restores it.

### Finding things
- **Search history by content.** The sliders button next to History's search finds commits that added or removed a piece of text (or match a regular expression), within a date range. Matching lines are marked in the diff.

### Staying up to date
- **Fetch in the background.** GitPilot fetches the open repository every 15 minutes and tells you when your branch has new commits to pull. It never asks for a password: if a remote needs one, it's skipped. Settings → General → Fetch in the background (off, 5, 15 or 30 minutes).

### Your other tools
- **Open in editor.** The toolbar's code button, the command palette and the file menus in Changes and History open the repository or a file in your editor (VS Code, VSCodium, Cursor, Zed, Sublime Text, JetBrains IDEs, Kate, gedit, or any editor you choose). In Blame, click a line number to open that line.
- **Open a terminal here.** From the toolbar's code button or the command palette.
- **Open in merge tool.** Conflicted files can be resolved in meld, kdiff3, VS Code or any tool `git mergetool` supports; the file is marked resolved when you save. Settings → Git → External tools.

### For beginners
- **Tips.** Short explanations appear the first time you stage, commit, publish a branch, hit a conflict, end up on a detached HEAD or open pull requests. Close a tip and it doesn't come back; Settings → General → Tips turns them off or shows closed ones again.

### Faster and easier to use
- **Large repositories.** The changed-file list stays fast with thousands of files, and status checks ask Git about less: reading the status of 50,000 changed files took under half a second in our test.
- **The sidebar collapses on its own** in narrow windows.
- **Tooltips** everywhere now use GitPilot's own style instead of the system's.
- **Accessibility.** The changed-file list is announced correctly by screen readers, and running operations are announced.

## 0.4.5 — 2026-10-25

### Work on more at once
- **Open a repository in its own window.** Right-click a repository in Repositories (or search for it in the command palette) and choose **Open in new window**. If it's already open in a window, that window comes to the front. Settings changed in one window apply to all of them.
- **Worktrees.** Branches → Worktrees → **New worktree…** checks out another branch in its own folder, so you can work on two branches without stashing. Open a worktree in GitPilot or in a new window, remove it (GitPilot refuses if it has changes that aren't committed), or clean up worktrees whose folders were deleted. Switching to a branch that's open in another worktree now explains why Git refuses.

### Repositories that include other things
- **Submodules.** Remotes lists a repository's submodules with their state (up to date, not downloaded, different commit checked out). **Download**, **Update** or **Update all**, with progress; open a submodule in GitPilot or a new window. Changed submodules in Changes have **Update submodule** in their menu.
- **Git LFS.** Overview shows which file types a repository stores with Git LFS and how many of those files are downloaded. **Store a file type with LFS…**, stop storing one, and set up LFS for the repository. If a repository uses LFS but it isn't installed, Changes says so before you commit pointer files by mistake.

### Signed commits
- **Commit signing setup.** Settings → Git → Commit signing: pick one of your SSH or GPG keys and turn signing on for all repositories or just the open one. SSH signatures are set up so Git can verify them.
- **Verified in History.** A commit's details show **Verified**, **Signed, unverified**, **Bad signature** and similar, with the signer on hover.

### Assistant
- **OpenCode.** Settings → Coding assistant (formerly Claude Code) lets the Assistant open **OpenCode** instead of Claude Code, with the same prompts. Claude Code is still used for AI commit messages when you pick it as the AI provider.

### Fixed
- A submodule that points to a folder on this computer now explains Git's safety block instead of showing a raw error.

## 0.4.2 — 2026-10-25

### GitHub
- **Sign in to GitHub.** Settings → GitHub. Paste a personal access token or, where this version offers it, sign in through your browser with a one-time code. The sign-in is kept in your system keychain, never in the settings file. Cloning, pulling and pushing keep using your usual Git credentials.
- **Clone from your repository list.** The clone window has a **Your GitHub repositories** tab: search your repositories (including organization and private ones), pick HTTPS or SSH, and the address and folder name are filled in.
- **Pull requests.** A new **Pull requests** section (Ctrl+7) lists open pull requests with their checks (passed, failed, running), review state and draft status. **Check out** brings one to your computer; a pull request from a fork gets a `pr-<number>` branch, and checking out again updates it without ever discarding your own commits. **Open on GitHub** opens it in your browser.
- **Open a pull request.** If your branch doesn't have one yet, **Create pull request** opens it from GitPilot, as a draft if you like. If the branch or some commits aren't on GitHub yet, GitPilot offers to push first. For forks, pull requests go to the original repository by default.

### AI
- **Explain a commit or a change.** The sparkles button in a commit's details (History) or above a file's diff (Changes) explains in plain language what changed.
- **Write a pull request description.** **Write with AI** in the pull request window drafts the title and description from the branch's commits and changes.
- **Conflict help.** **Ask AI** in a conflicted file suggests a resolution for each conflict, with a short explanation. Nothing changes until you choose **Use this**, and you can edit a suggestion before using it.
- As before, AI is off until you turn it on, files that look like secrets are never sent, and every answer says which model wrote it.

### Changed
- **Set up AI** buttons now open Settings at the AI section.

## 0.4.0 — 2026-10-21

### Everyday Git
- **Amend the last commit.** Tick **Amend last commit** in the commit box to change its message or add staged files to it. If that commit was already pushed, GitPilot asks first.
- **Undo the last commit.** Click **Undo** on the "Committed" message, or use History. The changes go back to staged and the message returns to the commit box.
- **Auto-refresh.** Changes appear as soon as you save a file. Folders in .gitignore (like node_modules) are skipped so large projects stay fast. Can be turned off in Settings → General.
- **Tags.** Create a tag (simple or with a message) from History or Branches, push it, or delete it locally and on the remote.
- **Stash selected files.** Right-click files in Changes to stash just those.
- **Discard a hunk or selected lines.** The opposite of line staging. A backup is kept, as with other discards.

### Understanding code
- **Blame.** See who last changed each line, and in which commit. Uncommitted lines are marked. Open it from a file's menu in Changes or History; clicking a commit opens it in History.
- **Commit graph.** History shows branches and merges as lines. It can be turned off.
- **Compare anything.** Compare two branches, tags or commits file by file, either since they split or directly. Open it from Branches or History.
- **Image previews.** Changed images (PNG, JPEG, GIF, WebP, BMP, ICO, AVIF) show before and after instead of "binary file changed".

### Conflicts and history
- **Conflict resolver.** For each conflict, choose **Keep mine**, **Keep theirs** or **Keep both**, or do it for the whole file.
- **Edit commits.** Right-click a commit in History → **Edit commits from here…** to reorder, combine, reword or remove commits.
- **Reset branch to a commit.** Right-click a commit → **Reset branch to here…** and choose to keep your changes staged, keep them unstaged, or discard everything after it.
- **Backups.** GitPilot saves a backup before every reset or commit edit. Branches → Backups lists them, and **Restore** puts the branch back (backing up the current state first, so that can be undone too).

### Fixed
- Dialogs opened from inside other dialogs now work, and Escape closes only the top one.
- Selected lines in a diff stay selected when the file list refreshes.

## 0.3.1 — 2026-10-21

### Added
- **Add to .gitignore.** Right-click any changed or new file and choose **Add to .gitignore…** to ignore that file, every file with the same extension, its whole folder, or a custom pattern. You see exactly what will be added before anything changes.
- **Files that are ignored but still tracked are explained.** Files committed before they were added to .gitignore kept showing up as changes with no explanation. They're now marked "ignored", and a notice offers **Stop tracking…**, which removes them from Git but keeps them on your computer.

### Fixed
- **Links open again.** Website, Source on GitHub, Release notes, Get a key, How to install and Open release page did nothing when clicked: GitPilot's permissions allowed opening links but not any actual address. Web links now open in your browser, and if a browser can't be opened you get a message with a Copy link button instead of silence.
- **Update notes are readable.** The update window showed release notes as raw text full of formatting symbols. It now shows proper headings, bullet points and bold text.
- **Notes look right when updating from older versions too.** The notes GitPilot downloads with an update are now clean plain text, so 0.3.0 and earlier show them neatly as well.

## 0.3.0 — 2026-10-21

### Added
- **Accent colours.** Classic blue stays the default. Settings → Appearance has 11 preset colours plus a custom colour picker, with a live preview. Buttons, selection, links and focus rings follow your choice in both light and dark themes, with readable contrast checked for every preset.
- **Line-ending guard.** Before you commit, GitPilot checks staged files for Windows line endings (CRLF) in repositories that use LF. Those commits make GitHub show every line of a file as changed, and pull request suggestions then fail with "context doesn't match". The commit box warns you and **Convert to LF** fixes the staged files and your working copies (originals are backed up). A one-click link adds `* text=auto` to `.gitattributes` so it doesn't happen again. Files meant to keep CRLF (`eol=crlf`, binary) are left alone. Can be turned off in Settings → Git.
- **OpenRouter is the default AI provider.** Save your OpenRouter key (kept in the system keychain), see that it works and how much you've used, and pick from OpenRouter's full model list with search, prices and a "Free only" filter. The default model is OpenRouter's Auto router.
- **Claude Code with your Claude account.** New AI provider: commit messages are written by Claude Code in the background using the Claude account you're signed in with (Pro, Max, Team or Enterprise), so no API key is needed. Choose Haiku, Sonnet or Opus. Settings shows whether you're signed in and has **Sign in with Claude**, which opens Claude Code's sign-in in a terminal.

### Changed
- **Settings rearranged** into General, Appearance, Git, AI, Claude Code, Updates and About, with icons and a search box. Updates and About have their own sections; line endings and commit conventions are together under Git → Committing.
- AI settings show providers as cards. Existing setups that never turned AI on move to OpenRouter; anyone who had configured a provider keeps it.
- Suggested commit message descriptions are shown reflowed in the suggestions list (the inserted text keeps its line breaks).

## 0.2.1 — 2026-10-20

### Fixed
- **Push rejected with no way to pull.** When a local branch wasn't linked to its remote copy (for example `main` vs. `origin/main` after adding a remote to an existing folder), Push was rejected with "Pull first", but Pull was disabled. Pull now works in that case and links the branch to its remote copy.
- **Branches that can't be fast-forwarded.** Instead of failing and pointing you to Settings, Pull now asks whether to **Merge** or **Rebase** this time.
- **Branches with unrelated histories** (for example, one side started from downloaded files and the other from files uploaded on GitHub) are now explained, with an option to **Combine histories** after you confirm.

### Changed
- The toolbar shows how an unlinked branch compares with its remote copy, marked **not linked**, including "Unrelated history" when the two share no commits.
- A rejected push shows a **Pull now** button in the error message.
- Push for an unlinked branch says "Push" and links the branch, instead of "Publish branch".

## 0.2.0 — 2026-10-20

### Added
- **Line-level staging.** Click the `+` / `−` markers in a diff to pick individual lines (Shift-click for a range), then "Stage N lines" or "Unstage N lines". Works in unified and side-by-side views. Deletions and their replacements are paired, so a partial selection keeps lines in their natural order.
- **Cancel long operations.** Fetch and push show a Cancel button in the progress strip; Clone has "Stop cloning". Git is asked to stop gracefully so it cleans up its own lock files, and a cancelled clone's partly downloaded folder is removed.
- **Merge** and **rebase** from the Branches view (right-click or `…` on a branch), with explanations of what each does. Rebasing a published branch requires an explicit acknowledgement that a force push will be needed.
- **Cherry-pick** commits from the Compare dialog (commits that exist only on the other branch).
- **Revert** a commit from History (context menu or the button in the commit details). Creates a new commit; history isn't rewritten.
- **Continue / Skip / Abort** for paused merges, rebases, cherry-picks and reverts, right in the Changes view. Abort and Skip ask for confirmation. Continue is disabled until every conflict is marked resolved.
- **In-app updates.** GitPilot checks GitHub Releases (at most once a day, or on demand in Settings → General) and updates itself in place: "Update to x.y.z" in the sidebar → Update now → Restart. Works for the Windows installers, AppImage and .deb; the CachyOS/Arch package points you to pacman instead. Updates are signature-checked before installing. See `docs/UPDATES.md`.
- **Branded Windows installers.** The setup EXE and MSI now show GitPilot artwork on the welcome, finish and inner pages, and list OLIT Technologies as the publisher.
- **Optional Windows code signing** in the build workflow: add a certificate as repository secrets and installers are signed automatically. See `docs/CODE_SIGNING.md`.

### Changed
- Git never opens a text editor from GitPilot (continuing a rebase/cherry-pick/revert keeps the prepared message).
- When an operation stops for conflicts, GitPilot says so as a pause, not a failure, and opens Changes.

### Fixed
- Clearer errors when uncommitted changes block a rebase, cherry-pick or revert.

### Known limitations
- Installers are still unsigned until a certificate is configured (see `docs/CODE_SIGNING.md`).
- Interactive rebase (reordering, squashing, editing commits) and reset aren't available.
- Pull can't be cancelled (stopping a pull mid-merge could leave the working tree half-updated).

## 0.1.0 — 2026-10-20

First preview: repositories, changes with hunk staging, diff viewer, commits, history, branches, stashes, remotes, fetch/pull/push, optional AI commit messages, Claude Code integration, command palette, light/dark themes. Packages for Debian/Ubuntu, Arch/CachyOS, AppImage and Windows (MSI/EXE via GitHub Actions).
