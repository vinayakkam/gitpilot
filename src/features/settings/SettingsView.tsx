import { useMemo, useState, type ReactNode } from "react";
import { Download, Flame, GitBranch, GitPullRequest, Info, MousePointer2, Palette, Search, Settings2, Smartphone, Sparkles, Terminal } from "lucide-react";
import { openLink } from "@/lib/links";
import type { CliToolInfo } from "@/bindings/CliToolInfo";
import type { Settings } from "@/bindings/Settings";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Field, Input, Select, Switch } from "@/components/ui/Field";
import { ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/useAsync";
import { burnTokens } from "@/features/fun/burnTokens";
import { plural } from "@/lib/format";
import { allowDesktopNotifications } from "@/lib/desktopNotify";
import { openTokenBurner } from "@/features/burner/openTokenBurner";
import { useStore, type SettingsTab } from "@/store/AppStore";
import { UpdateSettings } from "@/features/updates/UpdateSettings";
import { AiPane } from "./AiPane";
import { AppearancePane } from "./AppearancePane";
import { ExtendPane } from "./ExtendPane";
import { ClaudeAccount } from "./ClaudeAccount";
import { SigningSettings } from "./SigningSettings";
import { SettingsBackup } from "./SettingsBackup";
import { Diagnostics } from "./Diagnostics";
import { GitHubAccountCard } from "@/features/github/GitHubAccountCard";
import { RemotePane } from "./RemotePane";
import { githubAccountChanged } from "@/features/github/useGitHubAccount";
import { Group, PaneHeader, TextSetting, type PaneProps } from "./parts";
import { embedded } from "@/lib/embed";


/** Sections, in order, with words people might search for. */
const TABS: { id: SettingsTab; label: string; icon: ReactNode; keywords: string }[] = [
  { id: "general", label: "General", icon: <Settings2 size={15} />, keywords: "startup reopen last repository notifications success toast repositories auto refresh watch files changes fetch background remote new commits interval tips beginner help explain export import backup copy move another computer settings file" },
  { id: "appearance", label: "Appearance", icon: <Palette size={15} />, keywords: "theme dark light system accent colour color blue custom density compact diff layout side by side unified syntax highlighting" },
  { id: "git", label: "Git", icon: <GitBranch size={15} />, keywords: "git executable path identity name email initial branch main pull strategy fast-forward merge rebase commit message conventional line endings crlf lf gitattributes windows github pull request context signing sign gpg ssh key verified signature editor vscode code zed sublime jetbrains antigravity merge tool mergetool meld kdiff3 terminal" },
  { id: "github", label: "GitHub", icon: <GitPullRequest size={15} />, keywords: "github account sign in login token personal access oauth device pull requests clone repositories client id" },
  { id: "remote", label: "Remote control", icon: <Smartphone size={15} />, keywords: "remote control phone mobile pair pairing qr code scan relay android away from home college fetch pull push commit from phone" },
  { id: "ai", label: "AI", icon: <Sparkles size={15} />, keywords: "ai commit message suggestions openrouter model key api anthropic claude openai ollama lm studio privacy provider free" },
  { id: "claude", label: "Coding assistant", icon: <Terminal size={15} />, keywords: "assistant claude code opencode open code account sign in login subscription terminal executable path launch prompt" },
  { id: "extend", label: "Command line and MCP", icon: <Terminal size={15} />, keywords: "cli command line terminal gitpilot shell path mcp model context protocol server claude code opencode agent tools integration install launcher" },
  { id: "updates", label: "Updates", icon: <Download size={15} />, keywords: "update version check automatic install restart release" },
  { id: "about", label: "About", icon: <Info size={15} />, keywords: "about version platform data folder backups website github help user guide manual documentation diagnostics bug report issue copy" },
];

/** Inside another app, remote control stays with the program, and updates come with the app. */
const OWN_TABS = embedded ? TABS.filter((t) => t.id !== "remote" && t.id !== "updates") : TABS;

export function SettingsView() {
  const { settings, saveSettings, settingsTab: tab, setSettingsTab: setTab } = useStore();
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return OWN_TABS;
    const words = q.split(/\s+/);
    return OWN_TABS.filter((t) => words.every((w) => `${t.label} ${t.keywords}`.toLowerCase().includes(w)));
  }, [query]);
  const active = visible.some((t) => t.id === tab) ? tab : (visible[0]?.id ?? tab);

  if (!settings) return <div className="flex h-full items-center justify-center"><Spinner /></div>;
  const set = (patch: Partial<Settings>) => saveSettings(patch);
  const props: PaneProps = { settings, set, save: saveSettings };

  return (
    <div className="flex h-full min-h-0 bg-surface">
      <nav aria-label="Settings sections" className="flex w-[220px] shrink-0 flex-col gap-0.5 border-r border-border bg-bg px-2 py-4">
        <h2 className="px-2 pb-2 text-lg font-semibold">Settings</h2>
        <div className="relative mb-2">
          <Search size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-faint" />
          <Input aria-label="Search settings" placeholder="Search settings" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setQuery("")} className="pl-7" />
        </div>
        {visible.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={active === t.id ? "page" : undefined}
            onClick={() => setTab(t.id)}
            className={cx("flex h-8 w-full items-center gap-2.5 rounded px-2 text-left text-base", active === t.id ? "bg-surface-3 font-medium text-text" : "text-muted hover:bg-surface-2 hover:text-text")}
          >
            <span className={active === t.id ? "text-accent-text" : "text-faint"}>{t.icon}</span>
            {t.label}
          </button>
        ))}
        {visible.length === 0 && <p className="px-2 py-1 text-sm text-faint">No settings match “{query}”.</p>}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="max-w-2xl px-8 pb-10">
          {active === "general" && <GeneralPane {...props} />}
          {active === "appearance" && <AppearancePane {...props} />}
          {active === "git" && <GitPane {...props} />}
          {active === "github" && <GitHubPane {...props} />}
          {active === "remote" && <RemotePane />}
          {active === "ai" && <AiPane settings={settings} save={saveSettings} />}
          {active === "claude" && <AssistantPane {...props} />}
          {active === "extend" && <ExtendPane />}
          {active === "updates" && <UpdatesPane />}
          {active === "about" && <AboutPane />}
        </div>
      </div>
    </div>
  );
}

function GeneralPane({ settings, set }: PaneProps) {
  const { repos, setPage, notify, setSection } = useStore();
  return (
    <>
      <PaneHeader title="General" />
      <Group title="Startup">
        <Switch label="Reopen the last repository" checked={settings.reopenLastRepo} onChange={(reopenLastRepo) => void set({ reopenLastRepo })} />
      </Group>
      <Group title="Refreshing">
        <Switch label="Refresh automatically when files change" description="The file list updates as soon as you save in your editor. Files ignored by .gitignore (like node_modules) are skipped. When off, GitPilot refreshes when you switch back to it." checked={settings.autoRefresh} onChange={(autoRefresh) => void set({ autoRefresh })} />
        <Field label="Fetch in the background" hint="Checks the remote for new commits and tells you when your branch can pull. It never asks for a password: if the remote needs one, fetch once yourself.">
          {(p) => (
            <Select {...p} value={settings.autoFetchSeconds} onChange={(e) => void set({ autoFetchSeconds: Number(e.target.value) })}>
              <option value={0}>Off</option>
              <option value={15}>Every 15 seconds</option>
              <option value={30}>Every 30 seconds</option>
              <option value={60}>Every minute</option>
              <option value={300}>Every 5 minutes</option>
              <option value={900}>Every 15 minutes</option>
              <option value={1800}>Every 30 minutes</option>
            </Select>
          )}
        </Field>
      </Group>
      <Group title="Tips">
        <Switch label="Show tips for beginners" description="Short explanations the first time you stage, commit, publish, hit a conflict or open a pull request. Close one and it doesn't come back." checked={settings.tips} onChange={(tips) => void set({ tips })} />
        {settings.dismissedTips.length > 0 && (
          <div className="flex items-center justify-between gap-4">
            <p className="text-base text-muted">{settings.dismissedTips.length === 1 ? "1 tip closed." : `${settings.dismissedTips.length} tips closed.`}</p>
            <Button size="sm" onClick={() => void set({ dismissedTips: [] })}>Show closed tips again</Button>
          </div>
        )}
      </Group>
      <Group title="Fun">
        <Switch
          label="Fun mode"
          description="Pull by hauling a rope, push by shoving a car up a hill, fetch by throwing a ball for the dog, and commit with a rubber stamp. There's always a button to skip it."
          checked={settings.funMode}
          onChange={(funMode) => void set({ funMode })}
        />
        <Switch
          label="Token burner mode"
          description="Files gets a Live tab: watch a coding agent write, file by file, and see which agent it is (Claude Code, OpenCode, Codex…). Or replay your last commit being written, with a counter of the tokens nobody is spending. Watching only reads. Kashish thought this is fun. You can also tell it what you want done, and a pointer flies over and does it with GitPilot's own buttons, asking before it commits, pulls or pushes."
          checked={settings.tokenBurner}
          onChange={(tokenBurner) => void set({ tokenBurner })}
        />
        {settings.tokenBurner && (
          <div className="flex gap-2">
            <Button size="sm" icon={<Flame size={14} />} onClick={() => burnTokens(setSection)}>
              Burn some tokens
            </Button>
            <Button size="sm" icon={<MousePointer2 size={14} />} onClick={openTokenBurner}>
              Token burner
            </Button>
          </div>
        )}
      </Group>
      <Group title="Notifications">
        <Switch label="Show a notification when an operation succeeds" description="Errors are always shown." checked={settings.successNotifications} onChange={(successNotifications) => void set({ successNotifications })} />
        <Switch
          label="Desktop notifications"
          description="When GitPilot isn't in front, background fetch news (new commits, pull request checks and reviews) also appears as a desktop notification."
          checked={settings.desktopNotifications}
          onChange={async (desktopNotifications) => {
            if (desktopNotifications && !(await allowDesktopNotifications())) {
              notify({ tone: "error", title: "Notifications are blocked", body: "Allow notifications for GitPilot in your system settings, then turn this on again." });
              return;
            }
            void set({ desktopNotifications });
          }}
        />
      </Group>
      <Group title="Repositories">
        <div className="flex items-center justify-between gap-4">
          <p className="text-base text-muted">{repos.length} registered.</p>
          <Button size="sm" onClick={() => setPage("repositories")}>Manage repositories</Button>
        </div>
      </Group>
      <Group title="Back up settings">
        <SettingsBackup />
      </Group>
    </>
  );
}

function GitPane({ settings, set }: PaneProps) {
  const { info, refreshInfo, refreshStatus } = useStore();
  return (
    <>
      <PaneHeader title="Git" description="How GitPilot runs Git and what it checks before you commit." />
      <Group title="Git executable">
        {info?.gitError ? <ErrorNotice error={info.gitError} /> : info?.gitVersion ? <p className="text-base text-muted">Using Git {info.gitVersion} at <span className="selectable font-mono text-sm">{info.gitPath}</span></p> : null}
        <TextSetting
          label="Custom Git path"
          hint="Leave empty to find Git automatically (PATH, then common install locations)."
          value={settings.gitPath}
          mono
          browse="file"
          placeholder={info?.os === "windows" ? "C:\\Program Files\\Git\\cmd\\git.exe" : "/usr/bin/git"}
          onSave={async (gitPath) => {
            const ok = await set({ gitPath });
            await refreshInfo();
            void refreshStatus();
            return ok;
          }}
        />
      </Group>
      <Group title="Identity" description="Read from your global Git configuration. Repositories can override it.">
        <p className="text-base">
          {info?.globalIdentity?.name || info?.globalIdentity?.email ? (
            <span className="selectable">{info?.globalIdentity?.name ?? "(no name)"} &lt;{info?.globalIdentity?.email ?? "no email"}&gt;</span>
          ) : (
            <span className="text-muted">No global identity is set. GitPilot will ask for one when you first commit.</span>
          )}
        </p>
      </Group>
      <Group title="Committing">
        <Field label="Commit message convention" hint="Conventional Commits prefixes like feat: and fix:. The composer hints at the format; it never blocks a commit.">
          {(p) => (
            <Select {...p} value={settings.commitConvention} onChange={(e) => void set({ commitConvention: e.target.value as Settings["commitConvention"] })}>
              <option value="none">None</option>
              <option value="conventional">Conventional Commits</option>
            </Select>
          )}
        </Field>
        <Switch
          label="Check line endings before committing"
          description={
            <>
              Warns when staged files use Windows line endings (CRLF) in a repository that uses LF, and converts them in one click. Otherwise GitHub shows every line as changed and pull request suggestions fail with “context doesn't match”.
            </>
          }
          checked={settings.checkLineEndings}
          onChange={(checkLineEndings) => void set({ checkLineEndings })}
        />
      </Group>
      <Group title="Commit signing" description="Sign your commits with an SSH or GPG key so others can check they really came from you. Signed commits show Verified in History.">
        <SigningSettings />
      </Group>
      <Group title="Pull" description="What Pull does when your branch and the remote both have new commits.">
        <Field label="Strategy">
          {(p) => (
            <Select {...p} value={settings.pullStrategy} onChange={(e) => void set({ pullStrategy: e.target.value as Settings["pullStrategy"] })}>
              <option value="ffOnly">Fast-forward only (safest; stops if branches diverged)</option>
              <option value="merge">Merge (creates a merge commit when needed)</option>
              <option value="rebase">Rebase (replays your commits on top)</option>
            </Select>
          )}
        </Field>
      </Group>
      <Group title="External tools" description="Used by Open in editor (toolbar, file menus, Blame) and Open in merge tool (conflicts).">
        <ExternalTools settings={settings} set={set} />
      </Group>
      <Group title="New repositories">
        <TextSetting label="Initial branch name" hint="Used when GitPilot creates a repository. Leave empty to use Git's default (init.defaultBranch)." value={settings.defaultBranch} placeholder="main" mono onSave={(defaultBranch) => set({ defaultBranch })} />
      </Group>
    </>
  );
}

function ExternalTools({ settings, set }: Pick<PaneProps, "settings" | "set">) {
  const t = settings.tools;
  const editors = useAsync(() => api.editorList(), [t.editorPath]);
  const found = editors.data?.filter((e) => e.id !== "custom") ?? [];
  const setTools = (patch: Partial<typeof t>) => set({ tools: { ...t, ...patch } });
  return (
    <>
      <Field
        label="Code editor"
        hint={
          editors.loading
            ? undefined
            : found.length
              ? `${plural(found.length, "editor")} found on this computer.`
              : "No editor was found on this computer. Choose Other and enter its path."
        }
      >
        {(p) => (
          <Select {...p} value={t.editor} onChange={(e) => void setTools({ editor: e.target.value })}>
            <option value="">{found[0] ? `Automatic (${found[0].name})` : "Automatic"}</option>
            {found.map((e) => (
              <option key={e.id} value={e.id} title={e.path}>
                {e.name}
              </option>
            ))}
            {/* Keep showing a choice whose editor has since been uninstalled, rather than
                silently falling back to Automatic and leaving the setting looking wrong. */}
            {t.editor && t.editor !== "custom" && !found.some((e) => e.id === t.editor) && (
              <option value={t.editor}>{t.editor} (not found)</option>
            )}
            <option value="custom">Other…</option>
          </Select>
        )}
      </Field>
      {t.editor === "custom" && (
        <TextSetting label="Editor executable" hint="Opens the repository or file you choose; jumping to a line works for the editors listed above." value={t.editorPath} mono browse="file" onSave={(editorPath) => setTools({ editorPath })} />
      )}
      <TextSetting
        label="Merge tool"
        hint="A git mergetool name such as meld, kdiff3, vscode or vimdiff. Leave empty to use Git's merge.tool setting."
        value={t.mergeTool}
        placeholder="meld"
        mono
        onSave={(mergeTool) => setTools({ mergeTool: mergeTool.trim() })}
      />
    </>
  );
}

function GitHubPane({ settings, save }: PaneProps) {
  return (
    <>
      <PaneHeader title="GitHub" description="List your repositories when cloning, see open pull requests with their checks, open new ones, and check them out locally." />
      <Group title="Account">
        <GitHubAccountCard />
      </Group>
      <Group title="Git over HTTPS">
        <Switch
          label="Use this sign-in for clone, fetch, pull and push"
          description="For https://github.com addresses only, so private repositories work without a credential manager. SSH addresses and other hosts keep using your own Git credentials. When this is off, GitPilot uses the sign-in for GitHub's website features only. On by default."
          checked={settings.github.useForHttps}
          onChange={(useForHttps) => void save((s) => ({ ...s, github: { ...s.github, useForHttps } }))}
        />
      </Group>
      <Group title="Sign-in app" description="Signing in through the browser needs a GitHub OAuth app with device flow enabled. Leave this empty to use the one built into GitPilot, if your version has one.">
        <TextSetting
          label="OAuth app client ID"
          hint="Found on your OAuth app's page under GitHub → Settings → Developer settings. It isn't a secret."
          value={settings.github.clientId}
          mono
          placeholder="Ov23li…"
          onSave={async (clientId) => {
            const ok = await save((s) => ({ ...s, github: { ...s.github, clientId: clientId.trim() } }));
            githubAccountChanged();
            return ok;
          }}
        />
      </Group>
    </>
  );
}

function AssistantPane({ settings, save }: PaneProps) {
  const { info } = useStore();
  const cc = settings.claudeCode;
  const det = useAsync(() => api.claudeDetect(), [cc.path, cc.terminal]);
  const oc = useAsync(() => api.openCodeDetect(), [settings.opencode.path, cc.terminal]);
  const setCc = (p: Partial<Settings["claudeCode"]>) => save((s) => ({ ...s, claudeCode: { ...s.claudeCode, ...p } }));
  const terminal = det.data?.terminal ?? oc.data?.terminal;
  return (
    <>
      <PaneHeader title="Coding assistant" description="The Assistant opens Claude Code or OpenCode in a terminal in your repository, with a prompt built from its current state." />
      <Group title="Assistant">
        <Field label="Open the Assistant's prompts in">
          {(p) => (
            <Select {...p} value={settings.assistantTool} onChange={(e) => void save((s) => ({ ...s, assistantTool: e.target.value as Settings["assistantTool"] }))}>
              <option value="claudeCode">Claude Code</option>
              <option value="openCode">OpenCode</option>
            </Select>
          )}
        </Field>
      </Group>
      <Group title="Claude Code" description="Also used for AI commit messages when you pick “Claude Code” as the AI provider.">
        <ClaudeAccount />
        <ToolStatus name="Claude Code" loading={det.loading && !det.data} info={det.data} />
        <TextSetting label="Claude Code executable" hint="Leave empty to detect automatically." value={cc.path} mono browse="file" placeholder={info?.os === "windows" ? "%USERPROFILE%\\.local\\bin\\claude.exe" : "~/.local/bin/claude"} onSave={(path) => setCc({ path })} />
      </Group>
      <Group title="OpenCode">
        <ToolStatus name="OpenCode" loading={oc.loading && !oc.data} info={oc.data} installUrl="https://opencode.ai/docs" />
        <TextSetting
          label="OpenCode executable"
          hint="Leave empty to detect automatically. OpenCode uses the AI providers you set up in OpenCode itself."
          value={settings.opencode.path}
          mono
          browse="file"
          placeholder={info?.os === "windows" ? "%USERPROFILE%\\.opencode\\bin\\opencode.exe" : "~/.opencode/bin/opencode"}
          onSave={(path) => save((s) => ({ ...s, opencode: { ...s.opencode, path } }))}
        />
      </Group>
      {info?.os !== "windows" && (
        <Group title="Terminal" description="Coding assistants are terminal apps, so GitPilot opens them (and Claude's sign-in) in a terminal window.">
          <p className="text-base text-muted">{terminal ? <>Using <span className="font-mono text-sm">{terminal}</span>.</> : "No terminal emulator found."}</p>
          <TextSetting label="Terminal emulator" hint="Leave empty to use $TERMINAL or the first known terminal found (GNOME Terminal, Konsole, kitty, Alacritty, xterm…)." value={cc.terminal} mono placeholder="gnome-terminal" onSave={(terminal) => setCc({ terminal })} />
        </Group>
      )}
      <Group title="Launching">
        <Switch label="Send the selected prompt when opening" description="Starts the assistant with the Assistant's prompt as its first message." checked={cc.sendPromptOnLaunch} onChange={(sendPromptOnLaunch) => void setCc({ sendPromptOnLaunch })} />
      </Group>
    </>
  );
}

/** Where a command-line tool was found, or that it wasn't. */
function ToolStatus({ name, loading, info, installUrl }: { name: string; loading: boolean; info: CliToolInfo | null; installUrl?: string }) {
  if (loading) return <Spinner />;
  if (info?.found)
    return (
      <p className="text-base">
        Found {info.version ? `${name} ${info.version}` : name} at <span className="selectable font-mono text-sm">{info.path}</span> <span className="text-muted">(from {info.source})</span>
      </p>
    );
  return (
    <p className="text-base text-muted">
      Not found on PATH or in the usual install locations. Install {name}
      {installUrl && (
        <>
          {" "}
          (
          <button type="button" className="text-accent-text hover:underline" onClick={() => void openLink(installUrl)}>
            how to install
          </button>
          )
        </>
      )}
      , or enter its path below.
    </p>
  );
}

function UpdatesPane() {
  return (
    <>
      <PaneHeader title="Updates" description="GitPilot updates itself from GitHub Releases. Your repositories and settings are kept." />
      <Group title="Version">
        <UpdateSettings />
      </Group>
    </>
  );
}

function AboutPane() {
  const { info } = useStore();
  return (
    <>
      <PaneHeader title="About" />
      <Group title="GitPilot">
        <dl className="selectable grid grid-cols-[120px_1fr] gap-y-1 text-base">
          <dt className="text-muted">Version</dt><dd>{info?.version}</dd>
          <dt className="text-muted">Platform</dt><dd>{info?.os}</dd>
          <dt className="text-muted">Data folder</dt><dd className="truncate font-mono text-sm">{info?.dataDir}</dd>
        </dl>
        <p className="text-sm text-faint">Backups of discarded changes and line-ending conversions are kept in discard-backups inside the data folder.</p>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => void openLink("https://olittechnologies.co.in/projects/git-pilot/")}>Website</Button>
          <Button size="sm" onClick={() => void openLink("https://github.com/vinayakkam/gitpilot")}>Source on GitHub</Button>
          <Button size="sm" variant="ghost" onClick={() => void openLink("https://github.com/vinayakkam/gitpilot/releases")}>Release notes</Button>
        </div>
        <p className="text-sm text-faint">Made by OLIT Technologies.</p>
      </Group>
      <Group title="Help and bug reports">
        <Diagnostics />
      </Group>
    </>
  );
}
