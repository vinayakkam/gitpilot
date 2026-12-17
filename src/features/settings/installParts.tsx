import { CircleAlert, CircleCheck, CircleDashed } from "lucide-react";
import type { InstallReport } from "@/bindings/InstallReport";
import type { PlanStep } from "@/bindings/PlanStep";
import { Badge } from "@/components/ui/Misc";

/** The steps something would take, each with the command it runs or the file it touches. */
export function Plan({ steps, label }: { steps: PlanStep[]; label: string }) {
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
export function Done({ steps }: { steps: InstallReport[] }) {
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
export function NextStep({ steps }: { steps: InstallReport[] }) {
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
export function WhatRan({ steps }: { steps: InstallReport[] }) {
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
