import { CircleCheck, CircleDashed, CircleHelp, Hammer, Puzzle, Terminal, TriangleAlert } from "lucide-react";
import type { InstallState } from "@/bindings/InstallState";
import type { PlanStep } from "@/bindings/PlanStep";
import { Badge, ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/useAsync";
import { Group, PaneHeader } from "./parts";

const STATE: Record<InstallState, { label: string; icon: typeof CircleCheck; tone: string }> = {
  installed: { label: "Installed", icon: CircleCheck, tone: "text-success" },
  foreign: { label: "Something else has that name", icon: TriangleAlert, tone: "text-warning" },
  ready: { label: "Not installed yet", icon: CircleDashed, tone: "text-muted" },
  unknown: { label: "Can't tell on this machine", icon: CircleHelp, tone: "text-muted" },
};

function StateMark({ state }: { state: InstallState }) {
  const s = STATE[state];
  const Icon = s.icon;
  return (
    <span className={`flex shrink-0 items-center gap-1.5 text-sm ${s.tone}`}>
      <Icon size={14} aria-hidden />
      {s.label}
    </span>
  );
}

/** The steps an install would take, each with the file it touches. */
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
              {s.editsExisting && <Badge tone="warning">edits a file that exists</Badge>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Command line and MCP: what is coming, and what it would do to this machine.
 *
 * It is shown before it works on purpose. Both halves of it write somewhere outside GitPilot's
 * own folders -- a launcher on PATH, an entry in somebody's Claude Code or OpenCode
 * configuration -- and the right time to see exactly which files that means is before anything
 * is installed, not after. Everything on this page has been worked out by reading this machine.
 */
export function ExtendPane() {
  const s = useAsync(() => api.extendStatus(), []);

  if (s.error) return <ErrorNotice className="m-3" error={s.error} />;
  if (!s.data)
    return (
      <div className="flex justify-center p-6">
        <Spinner label="Looking at this machine" />
      </div>
    );
  const d = s.data;

  return (
    <>
      <PaneHeader
        title="Command line and MCP"
        description="A gitpilot command for the terminal, and GitPilot as an MCP server your coding agent can ask about a repository."
      />

      <div className="flex items-start gap-2 rounded border border-border bg-warning-bg px-3 py-2 text-sm text-warning">
        <Hammer size={15} className="mt-0.5 shrink-0" aria-hidden />
        <span>
          <strong>Arriving in {d.arrivesIn}.</strong> Nothing here is installed yet, and this page changes nothing.
          What it shows is real, though: GitPilot has looked at this machine to work out where each piece would go
          and which files it would touch, so you can see that before it does anything.
        </span>
      </div>

      <Group
        title="The gitpilot command"
        description="One small launcher on your PATH, so you can drive GitPilot from the terminal you are already in."
      >
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <Terminal size={15} className="shrink-0 text-muted" aria-hidden />
            <code className="font-mono text-base">gitpilot</code>
            <span className="flex-1" />
            <StateMark state={d.cli.state} />
          </div>
          {d.cli.foundAt && (
            <p className="text-sm text-muted">
              Something already answers to that name at <code className="font-mono text-xs">{d.cli.foundAt}</code>.
              GitPilot won't replace it without asking.
            </p>
          )}
          {d.cli.target && !d.cli.targetOnPath && (
            <p className="text-sm text-warning">
              <code className="font-mono text-xs">{d.cli.target}</code> isn't on your PATH yet, so installing the
              launcher there would need PATH changed too. That is a step you will be shown and asked about.
            </p>
          )}
          <Plan steps={d.cli.verbs} label="What it will do" />
          <Plan steps={d.cli.plan} label="What installing it will touch" />
        </div>
      </Group>

      <Group
        title="GitPilot as an MCP server"
        description="Registers GitPilot with your coding assistant, so it can ask what changed, what a commit did, or who is credited with a file — through GitPilot's own code rather than by parsing git output."
      >
        <div className="flex flex-col gap-4">
          {d.mcp.map((m) => (
            <div key={m.label} className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <Puzzle size={15} className="shrink-0 text-muted" aria-hidden />
                <span className="text-base font-medium">{m.label}</span>
                {m.hostInstalled ? (
                  <Badge tone="accent">found on this machine</Badge>
                ) : (
                  <Badge>not installed here</Badge>
                )}
                <span className="flex-1" />
                <StateMark state={m.state} />
              </div>
              <Plan steps={m.plan} label="What installing it will touch" />
            </div>
          ))}
          <Plan steps={d.mcpTools} label="The tools it will offer, all of them read-only" />
          <p className="text-sm text-faint">
            Read-only on purpose. An assistant that can ask what changed is useful; one that can commit on its own
            behalf is a different decision, and it will be asked separately rather than arriving with this.
          </p>
        </div>
      </Group>
    </>
  );
}
