import { useCallback, useState } from "react";
import { CircleCheck, CircleDashed, Download, Plug, Plus, Trash2 } from "lucide-react";
import type { AppError } from "@/bindings/AppError";
import type { CodingTool } from "@/bindings/CodingTool";
import type { InstallReport } from "@/bindings/InstallReport";
import type { PlanStep } from "@/bindings/PlanStep";
import type { ToolStatus } from "@/bindings/ToolStatus";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { Badge, ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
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

/** One coding tool: whether it is here, what it knows about, and the buttons that change that. */
function Tool({
  tool,
  serverName,
  onChanged,
  live,
}: {
  tool: ToolStatus;
  serverName: string;
  onChanged: () => void;
  /** Whether the buttons do anything yet. Off until 0.8.5. */
  live: boolean;
}) {
  const { notify } = useStore();
  const [busy, setBusy] = useState<"install" | "register" | string | null>(null);
  const [steps, setSteps] = useState<InstallReport[]>([]);
  const [error, setError] = useState<AppError | null>(null);

  const run = async (what: "install" | "register" | string, job: () => Promise<InstallReport[] | InstallReport>) => {
    setBusy(what);
    setError(null);
    setSteps([]);
    try {
      const out = await job();
      const list = Array.isArray(out) ? out : [out];
      setSteps(list);
      const ok = list.every((s) => s.ok);
      notify(
        ok
          ? { tone: "success", title: `${tool.label}: done` }
          : { tone: "error", title: `${tool.label}: that didn't finish`, body: "The steps below say how far it got." },
      );
      onChanged();
    } catch (e) {
      setError(toAppError(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-2.5 rounded border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Plug size={15} aria-hidden className="text-muted" />
        <span className="text-base font-medium">{tool.label}</span>
        {tool.installed ? (
          <span className="flex items-center gap-1.5 text-sm text-success">
            <CircleCheck size={14} aria-hidden />
            Installed{tool.version ? ` · ${tool.version}` : ""}
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-sm text-muted">
            <CircleDashed size={14} aria-hidden />
            Not installed
          </span>
        )}
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => void openLink(tool.docs)}>
          Its own instructions
        </Button>
        {live && !tool.installed && (
          <Button
            size="sm"
            icon={<Download size={14} />}
            loading={busy === "install"}
            disabled={busy !== null}
            onClick={() => void run("install", () => api.extendInstall(tool.tool))}
          >
            Install it
          </Button>
        )}
        {live && tool.installed && !tool.hasGitpilot && (
          <Button
            size="sm"
            icon={<Plus size={14} />}
            loading={busy === "register"}
            disabled={busy !== null}
            onClick={() => void run("register", () => api.extendRegisterSelf(tool.tool))}
          >
            Add GitPilot
          </Button>
        )}
      </div>

      {!tool.installed && (
        <p className="text-sm text-muted">
          GitPilot will install it with npm, for your user only — and Node.js first, on Windows, if you haven’t got
          it.
        </p>
      )}

      {tool.path && (
        <code className="truncate font-mono text-xs text-faint" title={tool.path}>
          {tool.path}
        </code>
      )}

      <div>
        <p className="text-sm font-medium text-muted">MCP servers it knows about</p>
        {tool.servers.length === 0 ? (
          <p className="mt-1 text-base text-muted">
            {tool.installed ? "None yet." : `Nothing to read until ${tool.label} is installed.`}
          </p>
        ) : (
          <ul className="mt-1 flex flex-col gap-1">
            {tool.servers.map((s) => (
              <li key={s.name} className="group flex flex-wrap items-center gap-2">
                <span className="text-base">{s.name}</span>
                {s.isGitpilot && <Badge tone="accent">GitPilot</Badge>}
                <code className="min-w-0 flex-1 truncate font-mono text-xs text-faint" title={s.command}>
                  {s.command || s.kind}
                </code>
                {live && (
                <IconButton
                  label={`Take ${s.name} out of ${tool.label}`}
                  icon={<Trash2 size={13} />}
                  size="sm"
                  disabled={busy !== null}
                  onClick={() => void run(s.name, () => api.extendMcpRemove(tool.tool, s.name))}
                />
                )}
              </li>
            ))}
          </ul>
        )}
        {tool.config && (
          <p className="mt-1 text-sm text-faint">
            Read from <code className="font-mono text-xs">{tool.config}</code>
            {tool.configExists ? "" : " (not there yet)"}
          </p>
        )}
      </div>

      {tool.hasGitpilot && (
        <p className="text-base text-success">
          {tool.label} has GitPilot as the server “{serverName}”.
        </p>
      )}

      {error && <ErrorNotice error={error} compact />}
      <Done steps={steps} />
      {steps.length === 0 && <Plan steps={tool.plan} label="What GitPilot would do" />}
    </div>
  );
}

/**
 * A server the user wants.
 *
 * Shows the command before it runs it: the name and the arguments are checked by the backend
 * first, and what finally runs is the tool's own `mcp add`, never GitPilot rewriting a file
 * that belongs to somebody else's program.
 */
function AddServer({ tools, onChanged, live }: { tools: ToolStatus[]; onChanged: () => void; live: boolean }) {
  const { notify } = useStore();
  const [tool, setTool] = useState<CodingTool>("claudeCode");
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [steps, setSteps] = useState<PlanStep[] | null>(null);
  const [done, setDone] = useState<InstallReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const described = () => {
    const parts = command.trim().split(/\s+/).filter(Boolean);
    return { name: name.trim(), command: parts[0] ?? "", args: parts.slice(1) };
  };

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
          : { tone: "error", title: "That didn't work", body: "The command and what it said are below." },
      );
      if (report.ok) {
        setName("");
        setCommand("");
      }
      onChanged();
    } catch (e) {
      setError(toAppError(e));
    } finally {
      setBusy(false);
    }
  };

  const ready = name.trim().length > 0 && command.trim().length > 0;
  const chosen = tools.find((t) => t.tool === tool);

  return (
    <div className="flex flex-col gap-2.5">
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
        <Field label="Name" className="w-44">
          {(a) => <Input {...a} value={name} onChange={(e) => setName(e.target.value)} placeholder="filesystem" />}
        </Field>
        <Field label="Command that starts it" className="min-w-[18rem] flex-1">
          {(a) => (
            <Input
              {...a}
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="npx -y @modelcontextprotocol/server-filesystem ."
            />
          )}
        </Field>
        <Button size="sm" variant="ghost" onClick={preview} disabled={!ready || busy}>
          Show the command
        </Button>
        {live && (
          <Button size="sm" icon={<Plus size={14} />} onClick={() => void add()} loading={busy} disabled={!ready || !chosen?.installed}>
            Add it
          </Button>
        )}
      </div>
      {live && chosen && !chosen.installed && (
        <p className="text-sm text-muted">{chosen.label} has to be installed before it can be told about a server.</p>
      )}
      {error && <ErrorNotice error={error} compact />}
      {steps && <Plan steps={steps} label="What GitPilot would run" />}
      {done && <Done steps={[done]} />}
    </div>
  );
}

/**
 * Settings → Command line and MCP.
 *
 * Installs Claude Code and OpenCode (with Node.js first, on Windows), and sets up the MCP
 * servers either of them should talk to — GitPilot itself included. Every button says what it
 * will run before it runs it, and shows the command afterwards.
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
        description="The coding tools on this machine, the MCP servers they talk to, and GitPilot as one of them."
      />

      {!s.installing && (
        <div className="rounded border border-warning-border bg-warning-soft p-3">
          <p className="text-base">
            <strong>Arriving in {s.arrivesIn}.</strong> Nothing here installs or writes anything yet, and this page
            changes nothing on your machine. What it shows is real: GitPilot has looked at this computer to work out
            what each step would do — which tools are here, where their MCP servers are kept, and the exact command it
            will run — so you can see all of it before any of it happens.
          </p>
        </div>
      )}

      {!s.npm && (
        <p className="text-base text-muted">
          npm isn’t here, and that is how GitPilot will install these tools.{" "}
          {s.windows
            ? "Installing one will install Node.js first, with winget."
            : "Install Node.js with your distribution’s package manager, or from nodejs.org."}
        </p>
      )}

      <Group title="The coding tools">
        <div className="flex flex-col gap-3">
          {s.tools.map((t) => (
            <Tool key={t.tool} tool={t} serverName={s.serverName} onChanged={reload} live={s.installing} />
          ))}
        </div>
      </Group>

      <Group
        title="Add a server"
        description="Say what starts it and GitPilot tells the tool, through that tool’s own MCP command rather than by editing its configuration file."
      >
        <AddServer tools={s.tools} onChanged={reload} live={s.installing} />
      </Group>

      <Group
        title={`GitPilot as an MCP server (“${s.serverName}”)`}
        description="So a coding agent can ask GitPilot about a repository instead of shelling out to git and parsing the output. Every tool it offers only reads."
      >
        <Plan steps={s.mcpTools} label="What an agent can ask for" />
      </Group>
    </div>
  );
}
