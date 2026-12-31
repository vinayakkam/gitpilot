// Typed wrappers around every Tauri command. Components never call invoke() directly.
import { Channel } from "@tauri-apps/api/core";
import { embedded } from "./embed";
import { invoke } from "./ipc";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { isMainWindow } from "./windows";
import type { AiProviderKind } from "@/bindings/AiProviderKind";
import type { RecentError } from "@/bindings/RecentError";
import type { AiSuggestions } from "@/bindings/AiSuggestions";
import type { AiText } from "@/bindings/AiText";
import type { AppInfo } from "@/bindings/AppInfo";
import type { Decision } from "@/bindings/Decision";
import type { Need } from "@/bindings/Need";
import type { Pairing } from "@/bindings/Pairing";
import type { IntegrateKind } from "@/bindings/IntegrateKind";
import type { IntegratePreview } from "@/bindings/IntegratePreview";
import type { UndoPoint } from "@/bindings/UndoPoint";
import type { PendingApproval } from "@/bindings/PendingApproval";
import type { RemoteActivity } from "@/bindings/RemoteActivity";
import type { RemoteAllow } from "@/bindings/RemoteAllow";
import type { RemoteComputer } from "@/bindings/RemoteComputer";
import type { Command as RemoteCommand } from "@/bindings/Command";
import type { Reply as RemoteReply } from "@/bindings/Reply";
import type { RemoteStatus } from "@/bindings/RemoteStatus";
import type { Area } from "@/bindings/Area";
import type { Branch } from "@/bindings/Branch";
import type { BranchComparison } from "@/bindings/BranchComparison";
import type { ClaudeAuthStatus } from "@/bindings/ClaudeAuthStatus";
import type { CliToolInfo } from "@/bindings/CliToolInfo";
import type { CommitDetail } from "@/bindings/CommitDetail";
import type { CreatedPull } from "@/bindings/CreatedPull";
import type { DeviceCode } from "@/bindings/DeviceCode";
import type { GitHubAccount } from "@/bindings/GitHubAccount";
import type { GitHubLink } from "@/bindings/GitHubLink";
import type { GitHubRepo } from "@/bindings/GitHubRepo";
import type { GitHubUser } from "@/bindings/GitHubUser";
import type { DiscardResult } from "@/bindings/DiscardResult";
import type { EolReport } from "@/bindings/EolReport";
import type { ExplainTarget } from "@/bindings/ExplainTarget";
import type { LastCommit } from "@/bindings/LastCommit";
import type { LfsStatus } from "@/bindings/LfsStatus";
import type { Backup } from "@/bindings/Backup";
import type { ConflictChoice } from "@/bindings/ConflictChoice";
import type { ConflictHelp } from "@/bindings/ConflictHelp";
import type { RebaseCommit } from "@/bindings/RebaseCommit";
import type { RebaseStep } from "@/bindings/RebaseStep";
import type { ResetMode } from "@/bindings/ResetMode";
import type { BlameResult } from "@/bindings/BlameResult";
import type { FileTimeline } from "@/bindings/FileTimeline";
import type { FileAttribution } from "@/bindings/FileAttribution";
import type { CreditSweep } from "@/bindings/CreditSweep";
import type { CodingTool } from "@/bindings/CodingTool";
import type { ExtendStatus } from "@/bindings/ExtendStatus";
import type { InstallMethod } from "@/bindings/InstallMethod";
import type { RunningAgent } from "@/bindings/RunningAgent";
import type { AgentWriter } from "@/bindings/AgentWriter";
import type { InstallReport } from "@/bindings/InstallReport";
import type { NewMcpServer } from "@/bindings/NewMcpServer";
import type { PlanStep } from "@/bindings/PlanStep";
import type { TreeEntry } from "@/bindings/TreeEntry";
import type { CommitFile } from "@/bindings/CommitFile";
import type { Tag } from "@/bindings/Tag";
import type { FileDiff } from "@/bindings/FileDiff";
import type { Identity } from "@/bindings/Identity";
import type { KeyStatus } from "@/bindings/KeyStatus";
import type { LogPage } from "@/bindings/LogPage";
import type { LogQuery } from "@/bindings/LogQuery";
import type { OpenRouterKeyInfo } from "@/bindings/OpenRouterKeyInfo";
import type { OpenRouterModel } from "@/bindings/OpenRouterModel";
import type { PathInspection } from "@/bindings/PathInspection";
import type { PrCheckout } from "@/bindings/PrCheckout";
import type { PullRequest } from "@/bindings/PullRequest";
import type { PrDescription } from "@/bindings/PrDescription";
import type { PullOptions } from "@/bindings/PullOptions";
import type { ProgressEvent } from "@/bindings/ProgressEvent";
import type { Remote } from "@/bindings/Remote";
import type { RepoRecord } from "@/bindings/RepoRecord";
import type { RepoStatus } from "@/bindings/RepoStatus";
import type { BurnerPlan } from "@/bindings/BurnerPlan";
import type { Settings } from "@/bindings/Settings";
import type { Signature } from "@/bindings/Signature";
import type { SigningConfig } from "@/bindings/SigningConfig";
import type { SigningFormat } from "@/bindings/SigningFormat";
import type { SigningKey } from "@/bindings/SigningKey";
import type { SigningScope } from "@/bindings/SigningScope";
import type { SequenceAction } from "@/bindings/SequenceAction";
import type { Stash } from "@/bindings/Stash";
import type { Submodule } from "@/bindings/Submodule";
import type { CheckRun } from "@/bindings/CheckRun";
import type { EditorInfo } from "@/bindings/EditorInfo";
import type { Issue } from "@/bindings/Issue";
import type { MergeMethod } from "@/bindings/MergeMethod";
import type { PullComment } from "@/bindings/PullComment";
import type { PullDetail } from "@/bindings/PullDetail";
import type { DiffSide } from "@/bindings/DiffSide";
import type { RepoLabel } from "@/bindings/RepoLabel";
import type { PullFile } from "@/bindings/PullFile";
import type { ReviewEvent } from "@/bindings/ReviewEvent";
import type { ReflogEntry } from "@/bindings/ReflogEntry";
import type { UpdateProgress } from "@/bindings/UpdateProgress";
import type { UpdateSupport } from "@/bindings/UpdateSupport";
import type { PastRelease } from "@/bindings/PastRelease";
import type { Worktree } from "@/bindings/Worktree";

export const api = {
  // app
  appInfo: () => invoke<AppInfo>("app_info"),
  settingsGet: () => invoke<Settings>("settings_get"),
  settingsSave: (settings: Settings) => invoke<Settings>("settings_save", { settings }),
  /** Writes the portable settings to Downloads (or home) and returns the file's path. */
  settingsExport: () => invoke<string>("settings_export"),
  /** Replaces the preferences with a file's, keeping this computer's own parts. */
  settingsImport: (path: string) => invoke<Settings>("settings_import", { path }),
  /** A plain-text report for bug reports, secrets and the home folder removed. */
  diagnosticsReport: (errors: RecentError[]) => invoke<string>("diagnostics_report", { errors }),
  secretStatus: (provider: AiProviderKind) => invoke<KeyStatus>("secret_status", { provider }),
  secretSet: (provider: AiProviderKind, key: string) => invoke<KeyStatus>("secret_set", { provider, key }),
  secretClear: (provider: AiProviderKind) => invoke<KeyStatus>("secret_clear", { provider }),
  updateSupport: () => invoke<UpdateSupport>("update_support"),
  updateVersions: () => invoke<PastRelease[]>("update_versions"),
  /** The newest published version, counting pre-releases only if that setting is on. */
  updateNewest: () => invoke<PastRelease | null>("update_newest"),
  updateInstallPacman: (onProgress: (p: UpdateProgress) => void) => {
    const ch = new Channel<UpdateProgress>();
    ch.onmessage = onProgress;
    return invoke<string>("update_install_pacman", { onProgress: ch });
  },

  // repositories
  repoList: () => invoke<RepoRecord[]>("repo_list"),
  repoInspectPath: (path: string) => invoke<PathInspection>("repo_inspect_path", { path }),
  repoAdd: (path: string) => invoke<RepoRecord>("repo_add", { path }),
  repoInit: (path: string) => invoke<RepoRecord>("repo_init", { path }),
  repoClone: (url: string, parent: string, name: string) => invoke<RepoRecord>("repo_clone", { url, parent, name }),
  repoRemove: (id: number) => invoke<void>("repo_remove", { id }),
  repoRelocate: (id: number, path: string) => invoke<RepoRecord>("repo_relocate", { id, path }),
  repoRename: (id: number, name: string) => invoke<RepoRecord>("repo_rename", { id, name }),
  /** Only the main window's choice is reopened at the next start. */
  // Inside another app, opening a repository there isn't what the program reopens next time.
  repoOpen: (id: number) => invoke<RepoRecord>("repo_open", { id, remember: isMainWindow() && !embedded }),
  /** Opens a repository in its own window, or focuses that window. */
  windowOpenRepo: (id: number) => invoke<void>("window_open_repo", { id }),
  /** Settings saved in any window. */
  onSettingsChanged: (cb: (s: Settings) => void): Promise<UnlistenFn> => listen<Settings>("settings-changed", (ev) => cb(ev.payload)),

  // working tree
  status: (id: number) => invoke<RepoStatus>("status_get", { id }),
  diffFile: (id: number, path: string, area: Area, origPath: string | null) =>
    invoke<FileDiff>("diff_file", { id, path, area, origPath }),
  stagePaths: (id: number, paths: string[]) => invoke<void>("stage_paths", { id, paths }),
  unstagePaths: (id: number, paths: string[]) => invoke<void>("unstage_paths", { id, paths }),
  stageAll: (id: number) => invoke<void>("stage_all", { id }),
  unstageAll: (id: number) => invoke<void>("unstage_all", { id }),
  repoWatch: (id: number) => invoke<void>("repo_watch", { id }),
  /** Fires when a watched repository's files change on disk. */
  onRepoChanged: (cb: (id: number) => void): Promise<UnlistenFn> => listen<number>("repo-changed", (ev) => cb(ev.payload)),
  repoUnwatch: (id: number) => invoke<void>("repo_unwatch", { id }),
  lastCommit: (id: number) => invoke<LastCommit | null>("last_commit", { id }),
  commitAmend: (id: number, message: string, confirmedPushed: boolean) => invoke<string>("commit_amend", { id, message, confirmedPushed }),
  commitUndo: (id: number, confirmedPushed: boolean) => invoke<string>("commit_undo", { id, confirmedPushed }),
  /** `fingerprint` is the shown hunk's: the backend refuses if the hunk changed since. */
  discardPartial: (id: number, path: string, header: string, fingerprint: string, lines: number[] | null) =>
    invoke<string | null>("discard_partial", { id, path, header, fingerprint, lines, confirmed: true }),
  stashPaths: (id: number, message: string, includeUntracked: boolean, paths: string[]) =>
    invoke<void>("stash_paths", { id, message, includeUntracked, paths }),
  fileBlame: (id: number, path: string, rev: string | null) => invoke<BlameResult>("file_blame", { id, path, rev }),
  fileTimeline: (id: number, path: string, limit: number) => invoke<FileTimeline>("file_timeline", { id, path, limit }),
  fileAttribution: (id: number, path: string) => invoke<FileAttribution>("file_attribution", { id, path }),
  treeList: (id: number, path: string | null) => invoke<TreeEntry[]>("tree_list", { id, path }),
  /** Commits on this branch whose message credits an agent, and what each would become. */
  /** Where the gitpilot command and the MCP registrations stand, and what installing them would touch. */
  extendStatus: () => invoke<ExtendStatus>("extend_status"),
  /** What setting one MCP server up will do, step by step, before anything runs. */
  extendPlan: (tool: CodingTool, server: NewMcpServer) => invoke<PlanStep[]>("extend_plan", { tool, server }),
  /**
   * Installs a coding tool: straight from its maker on Linux (no Node.js), with npm elsewhere
   * (bringing Node.js with winget on Windows). `method` overrides that choice.
   */
  extendInstall: (tool: CodingTool, onPhase: (phase: string) => void = () => {}, method: InstallMethod | null = null) => {
    const ch = new Channel<string>();
    ch.onmessage = onPhase;
    return invoke<InstallReport[]>("extend_install", { tool, method, onPhase: ch });
  },
  /** Opens a tool's own configuration file in the default app (only one that exists). */
  extendOpenConfig: (tool: CodingTool) => invoke<void>("extend_open_config", { tool }),
  /** Tells one tool about one MCP server, through that tool's own command. */
  extendMcpAdd: (tool: CodingTool, server: NewMcpServer) => invoke<InstallReport>("extend_mcp_add", { tool, server }),
  extendMcpRemove: (tool: CodingTool, name: string) => invoke<InstallReport>("extend_mcp_remove", { tool, name }),
  /** Registers GitPilot itself with one tool, as the MCP server it offers. */
  extendRegisterSelf: (tool: CodingTool) => invoke<InstallReport>("extend_register_self", { tool }),
  /** Starts `gitpilot mcp` as a coding tool would and asks it to list the repositories. */
  extendCheckSelf: () => invoke<InstallReport>("extend_check_self"),
  creditScan: (id: number, base: string | null) => invoke<CreditSweep>("credit_scan", { id, base }),
  /** Rewrites those commits' messages without the credit lines. Returns the backup made first. */
  creditStrip: (id: number, base: string | null, hashes: string[], confirmedPushed: boolean) =>
    invoke<Backup>("credit_strip", { id, base, hashes, confirmedPushed }),
  compareFiles: (id: number, base: string, head: string, threeDot: boolean) => invoke<CommitFile[]>("compare_files", { id, base, head, threeDot }),
  compareFileDiff: (id: number, base: string, head: string, threeDot: boolean, path: string, origPath: string | null) =>
    invoke<FileDiff>("compare_file_diff", { id, base, head, threeDot, path, origPath }),
  conflictResolveBlock: (id: number, path: string, index: number, choice: ConflictChoice) => invoke<number>("conflict_resolve_block", { id, path, index, choice }),
  conflictTakeSide: (id: number, path: string, current: boolean) => invoke<void>("conflict_take_side", { id, path, current }),
  /** Replaces one conflict with `text`, only if it still reads exactly `expected`. Returns the conflicts left. */
  conflictApplyText: (id: number, path: string, index: number, expected: string, text: string) =>
    invoke<number>("conflict_apply_text", { id, path, index, expected, text }),
  rebaseCommits: (id: number, base: string | null) => invoke<RebaseCommit[]>("rebase_commits", { id, base }),
  rebaseInteractive: (id: number, base: string | null, steps: RebaseStep[], confirmedPushed: boolean) =>
    invoke<Backup>("rebase_interactive", { id, base, steps, confirmedPushed }),
  branchReset: (id: number, target: string, mode: ResetMode) => invoke<UndoPoint | null>("branch_reset", { id, target, mode, confirmed: mode === "hard" }),
  backupList: (id: number) => invoke<Backup[]>("backup_list", { id }),
  reflogList: (id: number, limit: number) => invoke<ReflogEntry[]>("reflog_list", { id, limit }),
  editorList: () => invoke<EditorInfo[]>("editor_list"),
  editorOpen: (id: number, path: string | null, line: number | null) => invoke<void>("editor_open", { id, path, line }),
  /** Opens a document or picture from the repository in the system's own app for it (PDF reader, image viewer). */
  fileOpenDefault: (id: number, path: string) => invoke<void>("file_open_default", { id, path }),
  /** Coding agents (Claude Code, OpenCode, Codex…) whose working folder is in this repository. Names only. */
  agentsRunning: (id: number) => invoke<RunningAgent[]>("agents_running", { id }),
  agentWriters: (id: number) => invoke<AgentWriter[]>("agent_writers", { id }),
  terminalOpen: (id: number) => invoke<void>("terminal_open", { id }),
  conflictMergetool: (id: number, path: string) => invoke<void>("conflict_mergetool", { id, path }),
  backupRestore: (id: number, name: string) => invoke<void>("backup_restore", { id, name, confirmed: true }),
  backupDelete: (id: number, name: string) => invoke<void>("backup_delete", { id, name, confirmed: true }),
  tagList: (id: number) => invoke<Tag[]>("tag_list", { id }),
  tagCreate: (id: number, name: string, target: string, message: string) => invoke<void>("tag_create", { id, name, target, message }),
  tagDelete: (id: number, name: string) => invoke<void>("tag_delete", { id, name, confirmed: true }),
  tagPush: (id: number, remote: string, name: string, del: boolean) => invoke<void>("tag_push", { id, remote, name, delete: del, confirmed: del }),
  gitignoreAdd: (id: number, patterns: string[], untrack: string[]) =>
    invoke<string[]>("gitignore_add", { id, patterns, untrack, confirmed: untrack.length > 0 }),
  untrackPaths: (id: number, paths: string[]) => invoke<void>("untrack_paths", { id, paths, confirmed: true }),
  /** `withFiles` also lists LFS files and checks hooks (slower). */
  lfsStatus: (id: number, withFiles: boolean) => invoke<LfsStatus>("lfs_status", { id, withFiles }),
  lfsTrack: (id: number, pattern: string) => invoke<void>("lfs_track", { id, pattern }),
  lfsUntrack: (id: number, pattern: string) => invoke<void>("lfs_untrack", { id, pattern, confirmed: true }),
  lfsInstallHooks: (id: number) => invoke<void>("lfs_install_hooks", { id }),
  eolCheck: (id: number) => invoke<EolReport>("eol_check", { id }),
  eolFix: (id: number, paths: string[]) => invoke<number>("eol_fix", { id, paths }),
  eolAddGitattributes: (id: number) => invoke<boolean>("eol_add_gitattributes", { id }),
  hunkApply: (id: number, path: string, header: string, fingerprint: string, unstage: boolean) =>
    invoke<void>("hunk_apply", { id, path, header, fingerprint, unstage }),
  discardTracked: (id: number, paths: string[]) =>
    invoke<DiscardResult>("discard_tracked", { id, paths, confirmed: true }),
  discardUntracked: (id: number, paths: string[]) =>
    invoke<DiscardResult>("discard_untracked", { id, paths, confirmed: true }),
  commit: (id: number, message: string) => invoke<string>("commit_create", { id, message }),
  identityGet: (id: number) => invoke<Identity>("identity_get", { id }),
  identitySet: (id: number, name: string, email: string, global: boolean) =>
    invoke<void>("identity_set", { id, name, email, global }),
  filesSearch: (id: number, query: string) => invoke<string[]>("files_search", { id, query }),
  linesApply: (id: number, path: string, header: string, fingerprint: string, lines: number[], unstage: boolean) =>
    invoke<void>("lines_apply", { id, path, header, fingerprint, lines, unstage }),

  // history
  // The content and date filters are optional; the backend defaults them.
  log: (id: number, query: Omit<LogQuery, "content" | "regex" | "since" | "until"> & Partial<LogQuery>) => invoke<LogPage>("log_get", { id, query }),
  commitGet: (id: number, hash: string) => invoke<CommitDetail>("commit_get", { id, hash }),
  commitDiffFile: (id: number, hash: string, path: string, origPath: string | null) =>
    invoke<FileDiff>("commit_diff_file", { id, hash, path, origPath }),

  // integrating changes
  commitRevert: (id: number, hash: string) => invoke<void>("commit_revert", { id, hash }),
  /** Returns the point to undo to, or null when the branch didn't move. */
  commitCherryPick: (id: number, hash: string) => invoke<UndoPoint | null>("commit_cherry_pick", { id, hash }),
  branchMerge: (id: number, branch: string) => invoke<UndoPoint | null>("branch_merge", { id, branch }),
  /** What merging `other` in, or rebasing onto it, would do. Reads only. */
  integratePreview: (id: number, other: string, kind: IntegrateKind) => invoke<IntegratePreview>("integrate_preview", { id, other, kind }),
  /** Puts the branch back where an operation found it, if nothing happened since. Returns the backup of where it was. */
  undoOperation: (id: number, p: UndoPoint) => invoke<Backup>("undo_operation", { id, backup: p.backup, branch: p.branch, after: p.after, mode: p.mode, confirmed: true }),
  branchRebase: (id: number, onto: string) => invoke<UndoPoint | null>("branch_rebase", { id, onto, confirmed: true }),
  sequenceRun: (id: number, action: SequenceAction) => invoke<void>("sequence_run", { id, action, confirmed: true }),

  // branches & stashes
  branches: (id: number) => invoke<Branch[]>("branch_list", { id }),
  branchCreate: (id: number, name: string, start: string | null, checkout: boolean) =>
    invoke<void>("branch_create", { id, name, start, checkout }),
  branchSwitch: (id: number, name: string) => invoke<void>("branch_switch", { id, name }),
  branchCheckoutRemote: (id: number, remoteBranch: string, localName: string) =>
    invoke<void>("branch_checkout_remote", { id, remoteBranch, localName }),
  branchRename: (id: number, old: string, next: string) => invoke<void>("branch_rename", { id, old, new: next }),
  branchDelete: (id: number, name: string, force: boolean) =>
    invoke<void>("branch_delete", { id, name, force, confirmed: true }),
  branchDeleteRemote: (id: number, remote: string, branch: string) =>
    invoke<void>("branch_delete_remote", { id, remote, branch, confirmed: true }),
  branchCompare: (id: number, base: string, head: string) =>
    invoke<BranchComparison>("branch_compare", { id, base, head }),
  branchSetUpstream: (id: number, branch: string, upstream: string | null) =>
    invoke<void>("branch_set_upstream", { id, branch, upstream }),
  worktreeList: (id: number) => invoke<Worktree[]>("worktree_list", { id }),
  /** Returns the new worktree's folder. */
  worktreeAdd: (id: number, path: string, branch: string, newBranch: boolean, start: string | null) =>
    invoke<string>("worktree_add", { id, path, branch, newBranch, start }),
  worktreeRemove: (id: number, path: string) => invoke<void>("worktree_remove", { id, path, confirmed: true }),
  worktreePrune: (id: number) => invoke<void>("worktree_prune", { id }),
  stashList: (id: number) => invoke<Stash[]>("stash_list", { id }),
  stashPush: (id: number, message: string, includeUntracked: boolean) =>
    invoke<void>("stash_push", { id, message, includeUntracked }),
  stashApply: (id: number, index: number, pop: boolean) => invoke<void>("stash_apply", { id, index, pop }),
  stashDrop: (id: number, index: number) => invoke<void>("stash_drop", { id, index, confirmed: true }),

  // remotes & sync
  remotes: (id: number) => invoke<Remote[]>("remote_list", { id }),
  remoteAdd: (id: number, name: string, url: string) => invoke<void>("remote_add", { id, name, url }),
  remoteSetUrl: (id: number, name: string, url: string) => invoke<void>("remote_set_url", { id, name, url }),
  remoteRemove: (id: number, name: string) => invoke<void>("remote_remove", { id, name, confirmed: true }),
  /** `quiet`: background fetch (no progress, never asks for credentials, skipped if the repository is busy). */
  fetch: (id: number, remote: string | null, quiet = false) => invoke<void>("sync_fetch", { id, remote, quiet }),
  pull: (id: number, options: PullOptions | null = null) => invoke<UndoPoint | null>("sync_pull", { id, options }),
  push: (id: number, opts: { remote?: string | null; setUpstream?: boolean; forceWithLease?: boolean } = {}) =>
    invoke<void>("sync_push", {
      id,
      remote: opts.remote ?? null,
      setUpstream: opts.setUpstream ?? false,
      forceWithLease: opts.forceWithLease ?? false,
      confirmedForce: opts.forceWithLease ?? false,
    }),

  // commit signing (`id` null = global configuration)
  signingGet: (id: number | null) => invoke<SigningConfig>("signing_get", { id }),
  signingKeys: () => invoke<SigningKey[]>("signing_keys"),
  signingEnable: (id: number | null, scope: SigningScope, format: SigningFormat, key: string) =>
    invoke<SigningConfig>("signing_enable", { id, scope, format, key }),
  signingDisable: (id: number | null, scope: SigningScope) => invoke<SigningConfig>("signing_disable", { id, scope }),
  commitSignature: (id: number, hash: string) => invoke<Signature>("commit_signature", { id, hash }),

  // Remote control (a paired phone)
  remoteStatus: () => invoke<RemoteStatus>("remote_status"),
  remoteEnable: (enabled: boolean) => invoke<RemoteStatus>("remote_enable", { enabled }),
  remotePairStart: (name: string, allow: RemoteAllow) => invoke<Pairing>("remote_pair_start", { name, allow }),
  remoteDeviceRemove: (device: string) => invoke<RemoteStatus>("remote_device_remove", { device }),
  /** Checks for waiting commands now instead of at the next pass; returns how many were handled. */
  remotePollNow: () => invoke<number>("remote_poll_now"),
  /** What each paired device has asked this computer to do, newest first. */
  remoteActivity: (limit = 100) => invoke<RemoteActivity[]>("remote_activity", { limit }),
  remoteActivityClear: () => invoke<void>("remote_activity_clear"),
  /** Commands waiting for a yes or no, for a window that was opened after one was asked. */
  remoteApprovals: () => invoke<PendingApproval[]>("remote_approvals"),
  /** Answers one. False when it is no longer waiting: it timed out, or another window answered. */
  remoteApprovalAnswer: (id: string, decision: Decision) => invoke<boolean>("remote_approval_answer", { id, decision }),
  /** Turns one kind of command on or off for one device. */
  remoteDeviceAllow: (device: string, need: Need, allowed: boolean) =>
    invoke<RemoteStatus>("remote_device_allow", { device, need, allowed }),
  /** Fires when a device asks for something that needs a yes on this computer. */
  onRemoteApproval: (cb: (p: PendingApproval) => void): Promise<UnlistenFn> =>
    listen<PendingApproval>("remote-approval", (ev) => cb(ev.payload)),
  /** Fires when a waiting question is over -- answered elsewhere, or it timed out. */
  onRemoteApprovalDone: (cb: (id: string) => void): Promise<UnlistenFn> =>
    listen<string>("remote-approval-done", (ev) => cb(ev.payload)),
  // Driving another computer from this one.
  /** The computers this one can drive. */
  remoteControlList: () => invoke<RemoteComputer[]>("remote_control_list"),
  /** Adds one from a pairing code (the code itself or the whole link), and says hello to check it. */
  remoteControlAdd: (code: string, name: string) => invoke<RemoteComputer>("remote_control_add", { code, name }),
  remoteControlRemove: (device: string) => invoke<void>("remote_control_remove", { device }),
  /**
   * Runs one of the allowed commands on that computer. The answer is the far machine's own,
   * including its refusals -- this end cannot ask for anything a paired phone couldn't.
   */
  remoteControlRun: (device: string, command: RemoteCommand) => invoke<RemoteReply>("remote_control_run", { device, command }),

  /** Fires when a line has been added to the activity log. */
  onRemoteActivity: (cb: () => void): Promise<UnlistenFn> => listen("remote-activity-added", () => cb()),

  // GitHub
  githubAccount: () => invoke<GitHubAccount>("github_account"),
  githubDeviceStart: () => invoke<DeviceCode>("github_device_start"),
  /** Resolves once the user approved the sign-in on GitHub. Cancel with opCancel("github-login"). */
  githubDeviceWait: () => invoke<GitHubUser>("github_device_wait"),
  githubTokenSet: (token: string) => invoke<GitHubUser>("github_token_set", { token }),
  githubSignOut: () => invoke<void>("github_sign_out"),
  githubRepos: () => invoke<GitHubRepo[]>("github_repos"),
  githubLink: (id: number) => invoke<GitHubLink | null>("github_link", { id }),
  githubPulls: (owner: string, name: string) => invoke<PullRequest[]>("github_pulls", { owner, name }),
  githubPullCreate: (id: number, owner: string, name: string, base: string, title: string, body: string, draft: boolean) =>
    invoke<CreatedPull>("github_pull_create", { id, owner, name, base, title, body, draft }),
  githubPullCheckout: (id: number, owner: string, name: string, number: number) =>
    invoke<PrCheckout>("github_pull_checkout", { id, owner, name, number }),
  githubPullDetail: (owner: string, name: string, number: number) => invoke<PullDetail>("github_pull_detail", { owner, name, number }),
  githubPullFiles: (owner: string, name: string, number: number) => invoke<PullFile[]>("github_pull_files", { owner, name, number }),
  githubPullConversation: (owner: string, name: string, number: number) => invoke<PullComment[]>("github_pull_conversation", { owner, name, number }),
  githubPullChecks: (owner: string, name: string, sha: string) => invoke<CheckRun[]>("github_pull_checks", { owner, name, sha }),
  githubPullComment: (owner: string, name: string, number: number, body: string) => invoke<void>("github_pull_comment", { owner, name, number, body }),
  githubPullReview: (owner: string, name: string, number: number, event: ReviewEvent, body: string) => invoke<void>("github_pull_review", { owner, name, number, event, body }),
  githubPullMerge: (owner: string, name: string, number: number, method: MergeMethod, sha: string) =>
    invoke<void>("github_pull_merge", { owner, name, number, method, sha, confirmed: true }),
  githubPullDeleteBranch: (owner: string, name: string, branch: string) => invoke<void>("github_pull_delete_branch", { owner, name, branch, confirmed: true }),
  githubPullLineComment: (owner: string, name: string, number: number, sha: string, path: string, line: number, side: DiffSide, body: string) =>
    invoke<void>("github_pull_line_comment", { owner, name, number, sha, path, line, side, body }),
  githubPullReply: (owner: string, name: string, number: number, commentId: number, body: string) => invoke<void>("github_pull_reply", { owner, name, number, commentId, body }),
  githubPullReady: (nodeId: string) => invoke<void>("github_pull_ready", { nodeId }),
  githubPullRequestReviewers: (owner: string, name: string, number: number, logins: string[]) => invoke<void>("github_pull_request_reviewers", { owner, name, number, logins }),
  githubPullSetLabels: (owner: string, name: string, number: number, labels: string[]) => invoke<void>("github_pull_set_labels", { owner, name, number, labels }),
  githubLabels: (owner: string, name: string) => invoke<RepoLabel[]>("github_labels", { owner, name }),
  githubReviewerCandidates: (owner: string, name: string) => invoke<string[]>("github_reviewer_candidates", { owner, name }),
  githubPullRerunFailed: (owner: string, name: string, sha: string) => invoke<number>("github_pull_rerun_failed", { owner, name, sha }),
  githubIssues: (owner: string, name: string) => invoke<Issue[]>("github_issues", { owner, name }),
  githubIssueCreate: (owner: string, name: string, title: string, body: string) => invoke<Issue>("github_issue_create", { owner, name, title, body }),

  submoduleList: (id: number) => invoke<Submodule[]>("submodule_list", { id }),
  /** Downloads and checks out submodules (`paths` empty = all). Cancellable with opCancel("repo:<id>"). */
  submoduleUpdate: (id: number, paths: string[]) => invoke<void>("submodule_update", { id, paths }),

  /** Cancels a running clone ("clone:<window label>"), a fetch/push in a repository ("repo:<id>") or a GitHub sign-in ("github-login"). */
  opCancel: (key: string) => invoke<boolean>("op_cancel", { key }),

  // assistance
  aiSuggestCommit: (id: number) => invoke<AiSuggestions>("ai_suggest_commit", { id }),
  aiExplain: (id: number, target: ExplainTarget) => invoke<AiText>("ai_explain", { id, target }),
  /** `base` is the branch the pull request goes into, as a local ref (e.g. "origin/main"). */
  aiPrDescription: (id: number, base: string) => invoke<PrDescription>("ai_pr_description", { id, base }),
  tokenBurnerPlan: (id: number, said: string) => invoke<BurnerPlan>("token_burner_plan", { id, said }),
  voiceTypingOpen: () => invoke<void>("voice_typing_open"),
  aiConflictHelp: (id: number, path: string) => invoke<ConflictHelp>("ai_conflict_help", { id, path }),
  claudeDetect: () => invoke<CliToolInfo>("claude_detect"),
  openCodeDetect: () => invoke<CliToolInfo>("opencode_detect"),
  /** Opens the coding assistant chosen in Settings in a terminal in the repository. */
  assistantLaunch: (id: number, prompt: string | null) => invoke<void>("assistant_launch", { id, prompt }),
  claudeAuthStatus: () => invoke<ClaudeAuthStatus>("claude_auth_status"),
  claudeLogin: () => invoke<void>("claude_login"),
  openRouterModels: () => invoke<OpenRouterModel[]>("openrouter_models"),
  openRouterKeyInfo: () => invoke<OpenRouterKeyInfo>("openrouter_key_info"),
};

export function onProgress(cb: (e: ProgressEvent) => void): Promise<UnlistenFn> {
  return listen<ProgressEvent>("git-progress", (ev) => cb(ev.payload));
}
