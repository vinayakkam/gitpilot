# GitPilot user guide

GitPilot is a desktop app for Git on Windows and Linux. It runs the `git` you already have
installed, shows you what it is about to do, and explains in plain words when Git says no.

This guide walks through everyday work first, then the parts you'll need now and then. For
installing, see [INSTALL.md](../INSTALL.md).

- [Getting started](#getting-started)
- [The window](#the-window)
- [Everyday work: change, stage, commit](#everyday-work-change-stage-commit)
- [Sharing your work: fetch, pull, push](#sharing-your-work-fetch-pull-push)
- [Branches, merging and rebasing](#branches-merging-and-rebasing)
- [Undo and getting work back](#undo-and-getting-work-back)
- [Looking at the past](#looking-at-the-past)
- [GitHub](#github)
- [AI help](#ai-help)
- [Coding assistants and MCP](#coding-assistants-and-mcp)
- [Remote control](#remote-control)
- [Settings worth knowing](#settings-worth-knowing)
- [Keyboard](#keyboard)
- [When something goes wrong](#when-something-goes-wrong)

## Getting started

**Install Git first.** On Windows, install [Git for Windows](https://git-scm.com/download/win).
On Linux, use your distribution's package (`sudo apt install git`, `sudo pacman -S git`,
`sudo dnf install git`). GitPilot finds it on its own. If it can't, set the path in
Settings → Git.

**Tell Git who you are.** Every commit carries a name and an email address. If you haven't set
them, GitPilot asks for them the first time you commit.

**Add a repository.** The first screen offers three ways:

- **Open** a folder that is already a Git repository. If it isn't one, GitPilot asks whether to
  start one there. It never does that without asking.
- **Clone** one from an address (HTTPS or SSH), or from your GitHub list once you're signed in.
- **Create** a new, empty repository.

GitPilot remembers your repositories. Removing one from GitPilot never touches its files. If you
move or delete a folder, GitPilot notices and lets you point it at the new place.

## The window

On the left is the sidebar. Its top part lists the sections of the repository you have open:

| Section | What it's for |
| --- | --- |
| **Overview** | The repository at a glance: branch, sync state, recent commits. |
| **Changes** | What you changed since the last commit. You stage and commit here. |
| **History** | Every commit, with search. |
| **Files** | The repository as a folder tree. |
| **Branches** | Branches, tags, stashes, worktrees and Recover. |
| **Remotes** | Where the repository is shared (GitHub, GitLab, your own server). |
| **Pull requests** | GitHub pull requests and issues (needs a GitHub sign-in). |
| **Assistant** | Opens Claude Code or OpenCode in this repository. |

Below those are **Repositories** (all of them), **Computers** (other computers you can control)
and **Settings**. You can reorder or hide sections in Settings → Appearance.

The toolbar at the top shows the current branch and the buttons for **Fetch**, **Pull** and
**Push**.

## Everyday work: change, stage, commit

Git keeps your changes in three places, and GitPilot shows each one separately:

1. **Unstaged**: files you changed that aren't picked for the next commit yet.
2. **Staged**: changes picked for the next commit.
3. **Committed**: saved in the history.

Every file shows a letter as well as a colour: **M** modified, **A** added, **D** deleted,
**R** renamed, **U** untracked (a new file Git doesn't know yet), **!** conflicted.

**To commit:**

1. Open **Changes** and click a file to see its diff.
2. Stage what you want: a whole file (the checkbox or <kbd>Space</kbd>), everything at once,
   one **hunk** (a block of changed lines), or **single lines**. Staging part of a file lets you
   make small commits that each do one thing.
3. Write a summary, which is the first line, ideally under 72 characters. You can add a
   description below it.
4. Press **Commit** or <kbd>Ctrl</kbd>+<kbd>Enter</kbd>.

GitPilot never stages anything by itself, and it never skips your hooks or signing.

**Discarding changes** throws away edits you haven't committed, so GitPilot always asks first.
It also keeps a copy: a changed file is backed up into GitPilot's data folder first, and a new
file goes to the system trash, not into thin air.

**Ignoring files:** right-click a file → **Add to .gitignore** to ignore it, everything with its
extension, or its folder. A file committed before it was ignored is flagged, with a
**Stop tracking** button.

**Other things in Changes:** amend the last commit, undo the last commit (the changes come
back as staged), stash selected files, and fix Windows line endings. If you're about to commit
CRLF line endings into a repository that uses LF, GitPilot warns you and converts them in one
click.

## Sharing your work: fetch, pull, push

- **Fetch** downloads what's new on the remote. It changes none of your files or branches, so
  it is always safe. GitPilot fetches in the background (every minute by default) and tells you
  when there's something to pull.
- **Pull** brings those commits into your branch. By default it only **fast-forwards**: it
  moves your branch ahead when you have no commits of your own. If both sides have new commits,
  GitPilot says the branches have **diverged**. You then choose to merge or rebase, or set a
  default in Settings → Git.
- **Push** sends your commits to the remote. A branch that exists only on your computer is
  **published** the first time. If the remote has commits you don't have, the push is refused
  and GitPilot offers to pull first.

GitPilot never asks for a password. It uses your credential manager and SSH keys, the same
ones `git` in a terminal uses. For `https://github.com`, your GitHub sign-in in GitPilot is used
too (Settings → GitHub → Git over HTTPS).

**Force push** rewrites the remote's history. It is hidden under an advanced option, always uses
`--force-with-lease` (it refuses if someone else pushed in the meantime), and asks twice.

## Branches, merging and rebasing

A **branch** is a line of work. Make one for each feature or fix, so `main` stays working.

In **Branches** you can create, switch, rename and delete branches, check out a branch from the
remote, set which remote branch yours follows (its **upstream**), and see how far ahead or
behind it is. If you switch with uncommitted changes, GitPilot asks whether to take them with
you or stash them first.

**Merging** brings another branch's commits into yours. **Rebasing** replays your commits on top
of another branch, so history stays in a line. Rebasing rewrites your commits, so GitPilot asks
for extra confirmation if the branch was already pushed.

**Before a merge or rebase starts, GitPilot shows what it will do:** the commits coming in,
whether it's a fast-forward or makes a merge commit, which files are likely to conflict, and
any uncommitted changes Git would refuse to work over. The Merge button stays off while Git
would refuse. The preview follows your own Git settings, such as `merge.ff`.

**Conflicts.** When both sides changed the same lines, Git stops and asks you to choose.
GitPilot shows each conflict with **Keep mine**, **Keep theirs** and **Keep both**, per conflict
or per file. You can also open your merge tool (meld, kdiff3, VS Code…) or ask the AI for a
suggestion. When you're done, **Continue**. To go back to how things were, **Abort**.

**Cherry-pick** copies one commit onto your branch. **Revert** makes a new commit that undoes an
old one. Both are on a commit's menu in History.

**Edit commits** (in History) lets you reorder, combine, reword or remove your recent
commits. GitPilot saves a backup first.

Branches also holds **tags**, **stashes** and **worktrees** (another branch checked out in its
own folder), plus **submodules** and **Git LFS** when the repository uses them.

## Undo and getting work back

**Undo the last operation.** After a pull, merge, rebase, cherry-pick or reset, the success
message has an **Undo** button. It puts the branch back where it was, after you confirm. It only
works while nothing has happened since. A new commit, another operation or switching to a
different branch turns it off, because undoing then would lose that work too. Your uncommitted
changes are kept.

**Recover** (Branches → Recover) is the bigger safety net. It lists:

- where your repository has been: commits, resets, rebases, switches (Git's reflog), with commits
  that no branch keeps any more marked as lost;
- every backup GitPilot made before something risky: resets, history edits, force-deleted
  branches, undos.

Pick any point and make a branch there, or restore a backup. Restoring backs up where you are
first, so even that can be undone.

**Discarded changes** are in the `discard-backups` folder inside GitPilot's data folder
(Settings → About shows where), or in the system trash for new files.

## Looking at the past

- **History**: every commit, newest first, with a lane drawing for branches and merges. Search
  by message, `author:name` or a hash. Advanced search finds commits that added or removed some
  text, within dates and a folder. Click a commit for its details and the diff of each file.
- **A file's history**: right-click a file anywhere and choose its history. Renames are
  followed.
- **Blame**: who last changed each line, and in which commit.
- **Compare**: any two branches, tags or commits, file by file.
- **Files**: the whole repository as a tree, each file marked changed, untracked or ignored.
  Open a file or folder in your editor. **Timeline** shows every commit that touched a file.
  **Who wrote it** shows how much of a file comes from commits that credit a coding agent.
- Images get before/after previews.

## GitHub

Settings → GitHub → **Sign in to GitHub**, with a personal access token or in the browser with a
one-time code. The sign-in is kept in your system's keychain, never in a file.

Once signed in:

- **Clone** from your list of repositories.
- **Pull requests**: see open ones with their checks and reviews, check one out (forks too),
  open a new one (the AI can draft the description), and review: comment on lines, suggest
  changes, reply, approve or request changes, ask for reviewers, edit labels, re-run failed
  checks and merge.
- **Issues**: search, open new ones, and **Start work** on a branch named after the issue.

GitHub here means github.com. Other hosts work for everything Git does, but not for these
GitHub-only screens.

## AI help

AI is **off** until you turn it on in Settings → AI and read the privacy note. Your code is sent
to the provider you choose, and only when you ask for something.

- **Commit messages** from what you staged (only the staged diff is sent).
- **Explain** a commit or one file's changes.
- **Pull request** title and description.
- **Conflict suggestions** you review and can edit before they're applied.

Providers: **OpenRouter** (one key, many models, some free), **Claude Code** (your Claude
account, no key needed), the **Anthropic API**, or any **OpenAI-compatible** server, including
local ones like Ollama and LM Studio. Files that look like secrets (`.env`, keys, certificates)
are never sent. Keys go to your system's keychain. The AI never commits or changes anything by
itself.

## Coding assistants and MCP

**Assistant** opens Claude Code or OpenCode in a terminal in the repository, with a prompt
already filled in from the repository's real state. Choose which one in Settings → Coding
assistant. GitPilot never runs commands an assistant suggests.

**Settings → Command line and MCP** helps you install those tools and set them up. It can also
add GitPilot itself as an MCP server, so your coding agent can ask GitPilot about your
repositories: list them, read their status, history and diffs. It can't change anything.

## Remote control

Off until you turn it on (Settings → Remote control). Pair your phone by scanning a QR code;
there's no account or password. From the phone you can see your repositories and changes, stage,
commit, fetch, pull and push. Messages are sealed with a key only your two devices have, and the
relay that carries them can't read them.

Commit, pull and push ask on the computer first, unless you allowed them for that phone when
you paired it. If nobody answers within 30 seconds, the answer is no. Every command is written
to an activity log you can read and clear. A phone can never force-push, discard or change
settings.

The same pairing works between two computers: **Computers** in the sidebar lists the computers
this one can control.

Details: [REMOTE_CONTROL.md](REMOTE_CONTROL.md).

## Settings worth knowing

- **General**: reopen the last repository, auto-refresh, background fetch interval, beginner
  tips, notifications, fun mode, and **Back up settings**.
- **Appearance**: light, dark or system theme, accent colour, density, diff layout, the sidebar.
- **Git**: Git's path, the default branch name, how pull works (fast-forward only, merge or
  rebase), commit message style, line-ending checks, commit signing (SSH or GPG), your editor
  and merge tool.
- **Updates**: GitPilot checks for new versions and installs them in place. You can skip one
  version, opt in to pre-releases, or go back to an earlier version. See [UPDATES.md](UPDATES.md).

**Back up and move your settings.** Settings → General → Back up settings → **Export
settings** saves a file to your Downloads folder. **Import settings…** reads one back, on this
computer or another. Paired phones and computers, program paths and keys aren't included.
Importing leaves this computer's own ones as they are, so it never unpairs anything.

## Keyboard

| Keys | Does |
| --- | --- |
| <kbd>Ctrl</kbd>+<kbd>K</kbd> | Command palette: actions, branches, repositories, files, commits |
| <kbd>Ctrl</kbd>+<kbd>1</kbd>…<kbd>8</kbd> | Go to a section (the numbers are shown in the sidebar) |
| <kbd>Ctrl</kbd>+<kbd>,</kbd> | Settings |
| <kbd>Ctrl</kbd>+<kbd>Enter</kbd> | Commit |
| <kbd>↑</kbd> <kbd>↓</kbd> | Move through lists |
| <kbd>Space</kbd> or <kbd>Enter</kbd> | Stage or unstage the selected file in Changes |
| <kbd>Delete</kbd> | Discard the selected file's changes (asks first) |
| <kbd>Esc</kbd> | Close a dialog or menu |

Everything can be reached with the keyboard, and every dialog puts the focus on its main
control.

## When something goes wrong

Every error says in plain words what happened and what to do. **Technical details** under it
shows what Git said, with passwords and tokens removed.

Common ones:

- **Git isn't installed or couldn't be found.** Install Git, or set its path in Settings → Git.
- **Authentication failed.** Check that `git fetch` works for that remote in a terminal. GitPilot
  uses the same credential manager and SSH keys. For github.com, sign in again in Settings →
  GitHub.
- **The branches have diverged.** Both sides have new commits. Pull with merge or rebase
  (Settings → Git), or merge or rebase from Branches.
- **Your local changes would be overwritten.** Commit or stash them first.
- **The repository is locked.** Another Git program is running in it. Wait for it, or close it.
- **A blank window on Linux** under some graphics setups: start GitPilot with
  `WEBKIT_DISABLE_DMABUF_RENDERER=1`.
- **The keychain isn't available** (Linux): start GNOME Keyring or KWallet, or use the
  environment variables listed in the README.

**Reporting a bug.** Settings → About → **Copy diagnostics** (also in the command palette) puts
a report on your clipboard: GitPilot's and Git's versions, your system, a summary of your
settings and the last errors shown. Keys, tokens, file contents and your home folder are left
out. Paste it into a [new issue](https://github.com/vinayakkam/gitpilot/issues/new) along with
what you did and what you expected.
