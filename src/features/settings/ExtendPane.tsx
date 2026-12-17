import { type ReactNode, useCallback, useEffect, useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { CircleAlert, CircleCheck, CircleDashed, CircleX, Copy, FileText, Plug, RefreshCw, Trash2, Wand2 } from "lucide-react";
import type { AppError } from "@/bindings/AppError";
import type { ClaudeAuthStatus } from "@/bindings/ClaudeAuthStatus";
import type { InstallMethod } from "@/bindings/InstallMethod";
import type { InstallReport } from "@/bindings/InstallReport";
import type { NodeHint } from "@/bindings/NodeHint";
import type { ToolStatus } from "@/bindings/ToolStatus";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Badge, ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { Tip } from "@/components/ui/Tip";
import { api } from "@/lib/api";
import { toAppError } from "@/lib/errors";
import { openLink } from "@/lib/links";
import { useAsync } from "@/lib/useAsync";
import { useStore } from "@/store/AppStore";
import { AddServer } from "./AddServer";
import { NextStep, Plan, WhatRan } from "./installParts";
import { Group, PaneHeader } from "./parts";

type StepState = "done" | "todo" | "working" | "failed" | "you";
type StepId = "install" | "signIn" | "add" | "check";

const STATE_LABEL: Record<StepState, string> = {
  done: "Done",
  todo: "Not done yet",
  working: "Working on it",
  failed: "Didn't work",
  you: "Needs you",
};

/** Shape and colour both say it: status is never colour alone. */
function StepIcon({ state }: { state: StepState }) {
  switch (state) {
    case "done":
      return <CircleCheck size={16} aria-hidden className="text-success" />;
    case "working":
      return <Spinner size={14} className="m-px text-accent-text" />;
    case "failed":
      return <CircleX size={16} aria-hidden className="text-danger" />;
    case "you":
      return <CircleAlert size={16} aria-hidden className="text-warning" />;
    default:
      return <CircleDashed size={16} aria-hidden className="text-faint" />;
  }
}

/** Whether Claude Code is signed in, asked only once it is installed. */
function useClaudeAuth(enabled: boolean) {
  const [auth, setAuth] = useState<ClaudeAuthStatus | null>(null);
  const reload = useCallback(() => {
    if (!enabled) return;
    api.claudeAuthStatus().then(setAuth, () => setAuth(null));
  }, [enabled]);
  useEffect(reload, [reload]);
  return { auth, reload };
}

/**
 * One coding tool, set up from nothing to "your agent can see your repositories" with one
 * button. The steps are the ones a beginner would otherwise have to know about: install it,
 * sign in, connect GitPilot, and check that the connection answers.
 */
function Setup({ tool, npm, windows, direct, onChanged }: { tool: ToolStatus; npm: boolean; windows: boolean; direct: boolean; onChanged: () => void }) {
  const { notify } = useStore();
  const [running, setRunning] = useState<StepId | null>(null);
  const [failed, setFailed] = useState<StepId | null>(null);
  const [checked, setChecked] = useState<InstallReport | null>(null);
  const [reports, setReports] = useState<InstallReport[]>([]);
  const [error, setError] = useState<AppError | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [phase, setPhase] = useState<string | null>(null);
  const isClaude = tool.tool === "claudeCode";
  const { auth, reload: reloadAuth } = useClaudeAuth(isClaude && tool.installed);

  const state = (id: StepId, done: boolean): StepState =>
    running === id ? "working" : failed === id ? "failed" : done ? "done" : "todo";

  const blocked = !tool.installed && !npm && !windows && !direct; // no way to install here: the card above says what to do
  const signedIn = auth?.loggedIn === true;
  const everythingDone = tool.installed && tool.hasGitpilot && !!checked?.ok;

  const setUp = async (onlyCheck = false, method: InstallMethod | null = null) => {
    setError(null);
    setFailed(null);
    setReports([]);
    const all: InstallReport[] = [];
    const stage = async (id: StepId, job: () => Promise<InstallReport[] | InstallReport>) => {
      setRunning(id);
      try {
        const out = await job();
        const list = Array.isArray(out) ? out : [out];
        all.push(...list);
        setReports([...all]);
        if (list.every((r) => r.ok)) return true;
        setFailed(id);
        return false;
      } catch (e) {
        setError(toAppError(e));
        setFailed(id);
        return false;
      }
    };
    let ok = true;
    if (!onlyCheck && !tool.installed) ok = await stage("install", () => api.extendInstall(tool.tool, setPhase, method));
    setPhase(null);
    if (ok && !onlyCheck && !tool.hasGitpilot) ok = await stage("add", () => api.extendRegisterSelf(tool.tool));
    if (ok) {
      ok = await stage("check", async () => {
        const r = await api.extendCheckSelf();
        setChecked(r);
        return r;
      });
    }
    setRunning(null);
    notify(
      ok
        ? { tone: "success", title: `${tool.label} is connected to GitPilot` }
        : { tone: "error", title: `${tool.label}: setting up stopped`, body: "The step with a cross says what went wrong." },
    );
    if (isClaude) reloadAuth();
    onChanged();
  };

  const signIn = async () => {
    setSigningIn(true);
    try {
      await api.claudeLogin();
    } catch (e) {
      setError(toAppError(e));
      setSigningIn(false);
    }
  };

  const steps: { id: StepId; title: string; hint?: string; state: StepState; action?: ReactNode }[] = [
    {
      id: "install",
      title: `Install ${tool.label}`,
      hint: running === "install" && phase
        ? phase
        : tool.installed
        ? tool.version
          ? `Installed, version ${tool.version}.`
          : "Installed."
        : direct
          ? `For your user only, downloaded from ${tool.tool === "claudeCode" ? "Anthropic" : "OpenCode"}’s own site and checked against its published checksum. No Node.js needed.`
          : windows && !npm
            ? "For your user only. Node.js comes first, with winget — Windows’ own installer."
            : "For your user only, with npm. Nothing system-wide changes.",
      state: state("install", tool.installed),
    },
  ];
  if (isClaude) {
    steps.push({
      id: "signIn",
      title: "Sign in to your Claude account",
      hint: !tool.installed
        ? "After it’s installed."
        : signedIn
          ? `Signed in${auth?.method ? ` (${auth.method})` : ""}.`
          : signingIn
            ? "Finish signing in in the terminal that opened, then press Check again."
            : "Claude Code asks for this the first time; you can do it now.",
      state: !tool.installed ? "todo" : signedIn ? "done" : "you",
      action:
        tool.installed && !signedIn ? (
          <span className="flex gap-1.5">
            <Button size="sm" onClick={() => void signIn()}>
              Sign in
            </Button>
            {signingIn && (
              <Button size="sm" variant="ghost" icon={<RefreshCw size={12} />} onClick={reloadAuth}>
                Check again
              </Button>
            )}
          </span>
        ) : undefined,
    });
  }
  steps.push(
    {
      id: "add",
      title: `Connect GitPilot to ${tool.label}`,
      hint: tool.hasGitpilot
        ? `${tool.label} knows GitPilot as “gitpilot”.`
        : "So it can ask GitPilot about your repositories. GitPilot can only read; it never changes anything for an agent.",
      state: state("add", tool.hasGitpilot),
    },
    {
      id: "check",
      title: "Check that it works",
      hint: checked ? checked.output : "GitPilot starts itself the way the agent will and asks it a question.",
      state: state("check", !!checked?.ok),
    },
  );

  const chip = everythingDone ? (
    <Badge tone="success">Ready</Badge>
  ) : tool.installed ? (
    <Badge tone="warning">Partly set up</Badge>
  ) : (
    <Badge>Not set up</Badge>
  );

  return (
    <div className="flex flex-col gap-3 rounded border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Plug size={15} aria-hidden className="text-muted" />
        <span className="text-base font-medium">{tool.label}</span>
        {chip}
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => void openLink(tool.docs)}>
          Its own instructions
        </Button>
      </div>

      <ol className="flex flex-col gap-2" aria-label={`Setting up ${tool.label}`}>
        {steps.map((st) => (
          <li key={st.id} className="flex items-start gap-2.5">
            <span className="mt-0.5 flex w-4 shrink-0 justify-center">
              <StepIcon state={st.state} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-base">
                {st.title}
                <span className="sr-only">: {STATE_LABEL[st.state]}</span>
              </span>
              {st.hint && <span className="block text-sm text-muted">{st.hint}</span>}
            </span>
            {st.action}
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap items-center gap-2">
        {tool.installed && tool.hasGitpilot ? (
          <Button size="sm" variant={everythingDone ? "ghost" : "primary"} icon={<RefreshCw size={13} />} loading={running === "check"} disabled={running !== null} onClick={() => void setUp(true)}>
            {checked ? "Check again" : "Check it works"}
          </Button>
        ) : (
          <Button size="sm" variant="primary" icon={<Wand2 size={13} />} loading={running !== null} disabled={running !== null || blocked} onClick={() => void setUp()}>
            {tool.installed ? "Finish setting up" : "Set it up for me"}
          </Button>
        )}
        {!tool.installed && direct && npm && (
          <Button size="sm" variant="ghost" disabled={running !== null} onClick={() => void setUp(false, "npm")}>
            Install with npm instead
          </Button>
        )}
        {blocked && <span className="text-sm text-muted">Install Node.js first — see above.</span>}
      </div>

      {error && <ErrorNotice error={error} compact />}
      <NextStep steps={reports} />
      <WhatRan steps={reports} />
    </div>
  );
}

/**
 * Linux without npm. GitPilot doesn't run sudo, so it says the one command for this
 * distribution and checks again when asked, rather than "use your package manager".
 */
function NodeFirst({ hint, onRecheck }: { hint: NodeHint | null; onRecheck: () => void }) {
  const { notify } = useStore();
  const copy = (text: string) =>
    writeText(text).then(
      () => notify({ tone: "success", title: "Copied" }),
      () => notify({ tone: "error", title: "Couldn't copy", body: text }),
    );
  return (
    <div className="flex flex-col gap-2 rounded border border-border p-3">
      <p className="text-base font-medium">First, install Node.js</p>
      <p className="text-sm text-muted">
        Claude Code and OpenCode run on Node.js, and it isn’t on this computer yet. Installing it needs your password, so GitPilot leaves it to
        you: run this once in a terminal{hint ? ` on ${hint.distro}` : ""}, then press Check again.
      </p>
      {hint ? (
        <div className="flex items-center gap-2">
          <code className="selectable min-w-0 flex-1 truncate rounded bg-surface-2 px-2 py-1 font-mono text-sm">{hint.command}</code>
          <Button size="sm" icon={<Copy size={12} />} onClick={() => void copy(hint.command)}>
            Copy
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => void openLink("https://nodejs.org/en/download")}>
          Get Node.js from nodejs.org
        </Button>
      )}
      <Button size="sm" className="self-start" icon={<RefreshCw size={12} />} onClick={onRecheck}>
        Check again
      </Button>
    </div>
  );
}

/** What one tool already knows about, for the Advanced section. */
function ToolServers({ tool, onChanged }: { tool: ToolStatus; onChanged: () => void }) {
  const { notify } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<InstallReport[]>([]);
  const [error, setError] = useState<AppError | null>(null);

  const remove = async (name: string) => {
    setBusy(name);
    setError(null);
    try {
      const r = await api.extendMcpRemove(tool.tool, name);
      setDone([r]);
      notify(r.ok ? { tone: "success", title: `“${name}” taken out of ${tool.label}` } : { tone: "error", title: "That didn't work", body: "What it said is below." });
      onChanged();
    } catch (e) {
      setError(toAppError(e));
    } finally {
      setBusy(null);
    }
  };

  const openConfig = () => api.extendOpenConfig(tool.tool).catch((e) => setError(toAppError(e)));

  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm font-medium text-muted">MCP servers {tool.label} knows about</p>
      {tool.path && (
        <code className="truncate font-mono text-xs text-faint" title={tool.path}>
          {tool.path}
        </code>
      )}
      {tool.servers.length === 0 ? (
        <p className="text-base text-muted">{tool.installed ? "None yet." : `Nothing to read until ${tool.label} is installed.`}</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {tool.servers.map((s) => (
            <li key={s.name} className="group flex flex-wrap items-center gap-2">
              <span className="text-base">{s.name}</span>
              {s.isGitpilot && <Badge tone="accent">GitPilot</Badge>}
              <code className="min-w-0 flex-1 truncate font-mono text-xs text-faint" title={s.command}>
                {s.command || s.kind}
              </code>
              {tool.canRemove && (
                <IconButton
                  label={`Take ${s.name} out of ${tool.label}`}
                  icon={<Trash2 size={13} />}
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void remove(s.name)}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {tool.config && (
        <p className="text-sm text-faint">
          Read from <code className="font-mono text-xs">{tool.config}</code>
          {tool.configExists ? "" : " (not there yet)"}
        </p>
      )}
      {!tool.canRemove && tool.servers.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-muted">
            {tool.label} has no command for taking a server out, and GitPilot doesn’t edit its file. To remove one, open the file and delete its
            entry under “mcp”.
          </p>
          {tool.configExists && (
            <Button size="sm" icon={<FileText size={12} />} onClick={() => void openConfig()}>
              Open the file
            </Button>
          )}
        </div>
      )}
      {error && <ErrorNotice error={error} compact />}
      <NextStep steps={done} />
      <WhatRan steps={done} />
    </div>
  );
}

/**
 * Settings → Command line and MCP.
 *
 * Built for someone who has never heard of npm or MCP: one card per coding tool with a single
 * "Set it up for me", the steps in plain words, and the commands folded under "Show what ran".
 * Everything for people who already know -- the servers each tool knows, adding one, what
 * GitPilot offers an agent -- is under Advanced.
 */
export function ExtendPane() {
  const status = useAsync(() => api.extendStatus(), []);
  const reload = useCallback(() => void status.reload(), [status]);

  if (status.error) return <ErrorNotice error={status.error} />;
  if (!status.data) return <Spinner label="Looking at this machine" />;
  const s = status.data;

  return (
    <div className="flex flex-col gap-5">
      <PaneHeader
        title="Command line and MCP"
        description="Let a coding agent such as Claude Code or OpenCode ask GitPilot about your repositories: what changed, what a commit did, who wrote a file. GitPilot installs the agent and connects it for you."
      />

      <Tip id="mcp" title="What is MCP?">
        It’s how a coding agent talks to other programs. Once GitPilot is connected, the agent can ask it questions instead of guessing from
        raw git output. GitPilot only answers; it never changes anything on an agent’s behalf.
      </Tip>

      {!s.npm && !s.windows && !s.direct && <NodeFirst hint={s.nodeHint} onRecheck={reload} />}

      <div className="flex flex-col gap-3">
        {s.tools.map((t) => (
          <Setup key={t.tool} tool={t} npm={!!s.npm} windows={s.windows} direct={s.direct} onChanged={reload} />
        ))}
      </div>

      <details className="flex flex-col gap-4">
        <summary className="cursor-default text-base font-medium text-muted hover:text-text">Advanced</summary>
        <div className="mt-3 flex flex-col gap-5">
          <Group title="Servers each tool knows">
            <div className="flex flex-col gap-4">
              {s.tools.map((t) => (
                <ToolServers key={t.tool} tool={t} onChanged={reload} />
              ))}
            </div>
          </Group>
          <Group
            title="Add a server"
            description="Pick one, fill in what it asks for, and GitPilot tells each tool you tick — through that tool’s own MCP command, never by editing its configuration file."
          >
            <AddServer tools={s.tools} onChanged={reload} />
          </Group>
          <Group
            title={`GitPilot as an MCP server (“${s.serverName}”)`}
            description="The tool starts GitPilot with “mcp” and talks to it over stdio — no window opens and nothing listens on a port. Every tool it offers only reads."
          >
            <Plan steps={s.mcpTools} label="What an agent can ask for" />
          </Group>
        </div>
      </details>
    </div>
  );
}
