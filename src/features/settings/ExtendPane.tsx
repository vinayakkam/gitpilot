import { type ReactNode, useCallback, useEffect, useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { CircleAlert, CircleCheck, CircleDashed, CircleX, Copy, FileText, Plug, Plus, RefreshCw, Trash2, Wand2 } from "lucide-react";
import type { AppError } from "@/bindings/AppError";
import type { ClaudeAuthStatus } from "@/bindings/ClaudeAuthStatus";
import type { CodingTool } from "@/bindings/CodingTool";
import type { InstallReport } from "@/bindings/InstallReport";
import type { NodeHint } from "@/bindings/NodeHint";
import type { PlanStep } from "@/bindings/PlanStep";
import type { ToolStatus } from "@/bindings/ToolStatus";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { Badge, ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { Tip } from "@/components/ui/Tip";
import { api } from "@/lib/api";
import { toAppError } from "@/lib/errors";
import { openLink } from "@/lib/links";
import { useAsync } from "@/lib/useAsync";
import { useStore } from "@/store/AppStore";
import { Group, PaneHeader } from "./parts";

/** The steps something would take, each with the command it runs or the file it touches. */
function Plan({ steps, label }: { steps: PlanStep[]; label: string }) {
  if (steps.length === 0) return null;
  return (
    <div>
      <p className="text-sm font-medium text-muted">{label}</p>
      <ul className="mt-1 flex flex-col gap-1">
        {steps.map((s, i) => (
          <li key={i} className="flex flex-col gap-0.5 border-l-2 border-border pl-2.5">
            <span className="text-base">{s.what}</span>
            <span className="flex items-center gap-1.5">
              <code className="min-w-0 truncate font-mono text-xs text-faint" title={s.where}>
                {s.where}
              </code>
              {s.editsExisting && <Badge tone="warning">changes something that exists</Badge>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * What actually happened, step by step.
 *
 * The command is shown exactly as it was run, successful or not: an install that goes wrong
 * half way should leave you knowing which half, and able to finish it yourself in a terminal.
 */
function Done({ steps }: { steps: InstallReport[] }) {
  if (steps.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1.5" aria-label="What happened">
      {steps.map((s, i) => (
        <li key={i} className="flex flex-col gap-0.5 border-l-2 pl-2.5" style={{ borderColor: s.ok ? "var(--added)" : "var(--removed)" }}>
          <span className="flex items-center gap-1.5 text-base">
            {s.ok ? <CircleCheck size={13} className="text-success" aria-hidden /> : <CircleDashed size={13} className="text-danger" aria-hidden />}
            {s.what}
          </span>
          {s.ran && (
            <code className="min-w-0 truncate font-mono text-xs text-faint" title={s.ran}>
              {s.ran}
            </code>
          )}
          {s.output && <pre className="whitespace-pre-wrap break-words font-mono text-xs text-muted">{s.output}</pre>}
        </li>
      ))}
    </ul>
  );
}

/** The first thing to do about a failure GitPilot recognised, in plain words, outside the fold. */
function NextStep({ steps }: { steps: InstallReport[] }) {
  const advice = steps.find((s) => !s.ok && s.advice)?.advice;
  if (!advice) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded border border-warning/40 bg-surface-2 px-2.5 py-2 text-base">
      <CircleAlert size={15} aria-hidden className="mt-0.5 shrink-0 text-warning" />
      <span>
        <span className="font-medium">What to do: </span>
        {advice}
      </span>
    </p>
  );
}

/**
 * The commands behind a setup, folded away: a beginner reads the steps, and anyone who wants to
 * finish a half-done install by hand still has every command exactly as it ran. Open by itself
 * when something failed, because then the output is the useful part.
 */
function WhatRan({ steps }: { steps: InstallReport[] }) {
  if (steps.length === 0) return null;
  const failed = steps.some((s) => !s.ok);
  return (
    <details className="text-sm" open={failed}>
      <summary className="cursor-default text-muted hover:text-text">Show what ran</summary>
      <div className="mt-2">
        <Done steps={steps} />
      </div>
    </details>
  );
}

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
function Setup({ tool, npm, windows, onChanged }: { tool: ToolStatus; npm: boolean; windows: boolean; onChanged: () => void }) {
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

  const blocked = !tool.installed && !npm && !windows; // Linux without Node: the card above says what to do
  const signedIn = auth?.loggedIn === true;
  const everythingDone = tool.installed && tool.hasGitpilot && !!checked?.ok;

  const setUp = async (onlyCheck = false) => {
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
    if (!onlyCheck && !tool.installed) ok = await stage("install", () => api.extendInstall(tool.tool, setPhase));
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

/** Servers a beginner is likely to want, as npm publishes them. `ask` marks an argument to fill in. */
const COMMON_SERVERS: { name: string; label: string; about: string; command: string; args: string[]; ask?: string }[] = [
  {
    name: "filesystem",
    label: "Files in a folder",
    about: "Read and write files inside one folder you choose.",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-filesystem", ""],
    ask: "The folder it may use, e.g. /home/you/projects",
  },
  { name: "context7", label: "Library docs (Context7)", about: "Up-to-date documentation for libraries and frameworks.", command: "npx", args: ["-y", "@upstash/context7-mcp"] },
  { name: "playwright", label: "A web browser (Playwright)", about: "Open pages, click and read them.", command: "npx", args: ["-y", "@playwright/mcp@latest"] },
  { name: "memory", label: "Memory", about: "Notes the agent keeps between conversations.", command: "npx", args: ["-y", "@modelcontextprotocol/server-memory"] },
  {
    name: "sequential-thinking",
    label: "Step-by-step thinking",
    about: "Helps the agent work through a problem in steps.",
    command: "npx",
    args: ["-y", "@modelcontextprotocol/server-sequential-thinking"],
  },
];

/**
 * A server the user wants: picked from a short list, or typed.
 *
 * The program and each argument have a field of their own, so an argument with a space in it
 * stays one argument -- nothing is split on whitespace, and nothing reaches a shell. The command
 * can be shown before it runs; what finally runs is the tool's own `mcp add`, never GitPilot
 * rewriting a file that belongs to somebody else's program.
 */
function AddServer({ tools, onChanged }: { tools: ToolStatus[]; onChanged: () => void }) {
  const { notify } = useStore();
  const [tool, setTool] = useState<CodingTool>("claudeCode");
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState<string[]>([]);
  const [ask, setAsk] = useState<string | null>(null);
  const [steps, setSteps] = useState<PlanStep[] | null>(null);
  const [done, setDone] = useState<InstallReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const pick = (key: string) => {
    const c = COMMON_SERVERS.find((x) => x.name === key);
    if (!c) return;
    setName(c.name);
    setCommand(c.command);
    setArgs([...c.args]);
    setAsk(c.ask ?? null);
    setSteps(null);
    setDone(null);
  };

  const described = () => ({ name: name.trim(), command: command.trim(), args: args.map((a) => a.trim()).filter(Boolean) });

  const preview = () => {
    setDone(null);
    setError(null);
    api.extendPlan(tool, described()).then(setSteps).catch((e) => setError(toAppError(e)));
  };

  const add = async () => {
    setBusy(true);
    setError(null);
    setSteps(null);
    try {
      const report = await api.extendMcpAdd(tool, described());
      setDone(report);
      notify(
        report.ok
          ? { tone: "success", title: `“${name.trim()}” added` }
          : { tone: "error", title: "That didn't work", body: "What it said is below." },
      );
      if (report.ok) {
        setName("");
        setCommand("");
        setArgs([]);
        setAsk(null);
      }
      onChanged();
    } catch (e) {
      setError(toAppError(e));
    } finally {
      setBusy(false);
    }
  };

  const missingAsk = ask !== null && args.some((a) => a.trim() === "");
  const ready = name.trim().length > 0 && command.trim().length > 0 && !missingAsk;
  const chosen = tools.find((t) => t.tool === tool);
  const setArg = (i: number, v: string) => setArgs(args.map((a, j) => (j === i ? v : a)));

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Which tool" className="w-44">
          {(a) => (
            <select
              {...a}
              className="h-8 w-full rounded border border-border bg-surface px-2 text-base"
              value={tool}
              onChange={(e) => setTool(e.target.value as CodingTool)}
            >
              {tools.map((t) => (
                <option key={t.tool} value={t.tool}>
                  {t.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Start from a common server" className="min-w-[16rem] flex-1">
          {(a) => (
            <select {...a} className="h-8 w-full rounded border border-border bg-surface px-2 text-base" value="" onChange={(e) => pick(e.target.value)}>
              <option value="">Choose one, or fill in your own below…</option>
              {COMMON_SERVERS.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.label} — {c.about}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <Field label="Name" className="w-44">
          {(a) => <Input {...a} value={name} onChange={(e) => setName(e.target.value)} placeholder="filesystem" />}
        </Field>
        <Field label="Program" className="w-44">
          {(a) => <Input {...a} value={command} onChange={(e) => setCommand(e.target.value)} placeholder="npx" />}
        </Field>
      </div>

      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-medium text-muted">Arguments, one per field</p>
        {args.map((v, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <Input
              aria-label={`Argument ${i + 1}`}
              className="flex-1 font-mono"
              value={v}
              onChange={(e) => setArg(i, e.target.value)}
              placeholder={ask && v === "" ? ask : undefined}
            />
            <IconButton label={`Remove argument ${i + 1}`} icon={<Trash2 size={13} />} size="sm" onClick={() => setArgs(args.filter((_, j) => j !== i))} />
          </div>
        ))}
        <Button size="sm" variant="ghost" className="self-start" icon={<Plus size={12} />} onClick={() => setArgs([...args, ""])}>
          Add an argument
        </Button>
        {missingAsk && ask && <p className="text-sm text-muted">Fill in: {ask}.</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={preview} disabled={!ready || busy}>
          Show the command
        </Button>
        <Button size="sm" icon={<Plus size={14} />} onClick={() => void add()} loading={busy} disabled={!ready || !chosen?.installed}>
          Add it
        </Button>
      </div>
      {chosen && !chosen.installed && (
        <p className="text-sm text-muted">{chosen.label} has to be installed before it can be told about a server.</p>
      )}
      {error && <ErrorNotice error={error} compact />}
      {steps && <Plan steps={steps} label="What GitPilot will run" />}
      {done && <NextStep steps={[done]} />}
      {done && <Done steps={[done]} />}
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

      {!s.npm && !s.windows && <NodeFirst hint={s.nodeHint} onRecheck={reload} />}

      <div className="flex flex-col gap-3">
        {s.tools.map((t) => (
          <Setup key={t.tool} tool={t} npm={!!s.npm} windows={s.windows} onChanged={reload} />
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
            description="Say what starts it and GitPilot tells the tool, through that tool’s own MCP command rather than by editing its configuration file."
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
