import { useState } from "react";
import { CircleCheck, CircleDashed, Plug, Terminal } from "lucide-react";
import type { CodingTool } from "@/bindings/CodingTool";
import type { PlanStep } from "@/bindings/PlanStep";
import type { ToolStatus } from "@/bindings/ToolStatus";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { Badge, ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { api } from "@/lib/api";
import { toAppError } from "@/lib/errors";
import { openLink } from "@/lib/links";
import { useAsync } from "@/lib/useAsync";
import type { AppError } from "@/bindings/AppError";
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

/** One coding tool: whether it is here, what it knows about, and what would be done to it. */
function Tool({ tool, serverName }: { tool: ToolStatus; serverName: string }) {
  return (
    <div className="flex flex-col gap-2.5 rounded border border-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Terminal size={15} aria-hidden className="text-muted" />
        <span className="text-base font-medium">{tool.label}</span>
        {tool.installed ? (
          <span className="flex items-center gap-1.5 text-sm text-success">
            <CircleCheck size={14} aria-hidden />
            Installed{tool.version ? ` · ${tool.version}` : ""}
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-sm text-muted">
            <CircleDashed size={14} aria-hidden />
            Not installed yet
          </span>
        )}
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => void openLink(tool.docs)}>
          Its own instructions
        </Button>
      </div>

      {tool.path && (
        <code className="truncate font-mono text-xs text-faint" title={tool.path}>
          {tool.path}
        </code>
      )}

      <div>
        <p className="text-sm font-medium text-muted">MCP servers it already knows about</p>
        {tool.servers.length === 0 ? (
          <p className="mt-1 text-base text-muted">
            {tool.installed ? "None yet." : `Nothing to read until ${tool.label} is installed.`}
          </p>
        ) : (
          <ul className="mt-1 flex flex-col gap-1">
            {tool.servers.map((s) => (
              <li key={s.name} className="flex flex-wrap items-center gap-2">
                <Plug size={13} aria-hidden className="text-muted" />
                <span className="text-base">{s.name}</span>
                {s.isGitpilot && <Badge tone="accent">GitPilot</Badge>}
                <code className="min-w-0 truncate font-mono text-xs text-faint" title={s.command}>
                  {s.command || s.kind}
                </code>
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
          {tool.label} already has GitPilot as the server “{serverName}”.
        </p>
      )}

      <Plan steps={tool.plan} label="What GitPilot would do" />
    </div>
  );
}

/**
 * A server the user wants, and what setting it up would take.
 *
 * It only ever shows the plan: the point of the form before 0.8.5 is that the command going to
 * be run is checked and on the screen, rather than discovered afterwards.
 */
function AskForServer({ tools }: { tools: ToolStatus[] }) {
  const [tool, setTool] = useState<CodingTool>("claudeCode");
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [steps, setSteps] = useState<PlanStep[] | null>(null);
  const [error, setError] = useState<AppError | null>(null);

  const show = () => {
    const parts = command.trim().split(/\s+/).filter(Boolean);
    setSteps(null);
    setError(null);
    api
      .extendPlan(tool, { name: name.trim(), command: parts[0] ?? "", args: parts.slice(1) })
      .then(setSteps)
      .catch((e) => setError(toAppError(e)));
  };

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
        <Button size="sm" onClick={show} disabled={!name.trim() || !command.trim()}>
          Show what it would do
        </Button>
      </div>
      {error && <ErrorNotice error={error} compact />}
      {steps && <Plan steps={steps} label="What GitPilot would run" />}
    </div>
  );
}

/**
 * Settings → Command line and MCP.
 *
 * Everything on this page reads. It is the framework for 0.8.5: the detection is the risky,
 * machine-specific half and it is worth having, testing and showing first, so that when the
 * doing arrives every step it takes has already been on the screen.
 */
export function ExtendPane() {
  const status = useAsync(() => api.extendStatus(), []);

  if (status.error) return <ErrorNotice error={status.error} />;
  if (!status.data) return <Spinner label="Looking at this machine" />;
  const s = status.data;

  return (
    <div className="flex flex-col gap-5">
      <PaneHeader
        title="Command line and MCP"
        description="The coding tools on this machine, the MCP servers they talk to, and GitPilot as one of them."
      />

      <div className="rounded border border-warning-border bg-warning-soft p-3">
        <p className="text-base">
          <strong>Arriving in {s.arrivesIn}.</strong> Nothing here is installed or written yet, and this page changes
          nothing. What it shows is real: GitPilot has looked at this machine to work out what each step would do, so
          you can see it before it does anything.
        </p>
      </div>

      {!s.npm && (
        <p className="text-base text-warning">
          npm isn’t on this machine, and that is how GitPilot would install either tool. Install Node.js, or follow
          each tool’s own instructions.
        </p>
      )}

      <Group title="The coding tools">
        <div className="flex flex-col gap-3">
          {s.tools.map((t) => (
            <Tool key={t.tool} tool={t} serverName={s.serverName} />
          ))}
        </div>
      </Group>

      <Group
        title="A server you want"
        description="Say what starts it and GitPilot shows the command it would run, through the tool’s own MCP command rather than by editing its configuration."
      >
        <AskForServer tools={s.tools} />
      </Group>

      <Group
        title={`GitPilot as an MCP server (“${s.serverName}”)`}
        description="So a coding agent can ask GitPilot about a repository instead of shelling out to git and parsing the output. Every tool it would offer only reads."
      >
        <Plan steps={s.mcpTools} label="What an agent could ask for" />
      </Group>
    </div>
  );
}
