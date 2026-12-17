import { useEffect, useMemo, useState } from "react";
import { CircleCheck, CircleX, FolderOpen, Globe, Plus, SquareTerminal, Trash2, Wrench } from "lucide-react";
import type { AppError } from "@/bindings/AppError";
import type { CodingTool } from "@/bindings/CodingTool";
import type { InstallReport } from "@/bindings/InstallReport";
import type { NewMcpServer } from "@/bindings/NewMcpServer";
import type { PlanStep } from "@/bindings/PlanStep";
import type { ToolStatus } from "@/bindings/ToolStatus";
import { Button } from "@/components/ui/Button";
import { Checkbox, Field, Input } from "@/components/ui/Field";
import { IconButton } from "@/components/ui/IconButton";
import { ErrorNotice } from "@/components/ui/Misc";
import { Segmented } from "@/components/ui/Segmented";
import { cx } from "@/components/ui/cx";
import { api } from "@/lib/api";
import { toAppError } from "@/lib/errors";
import { pickFolder } from "@/lib/repoFlows";
import { useStore } from "@/store/AppStore";
import { NextStep, Plan, WhatRan } from "./installParts";
import { customServer, fillPreset, type Pair, PRESETS } from "./mcpPresets";

const CUSTOM = "custom";

type Result = { tool: CodingTool; label: string; report?: InstallReport; error?: AppError };

/** One name=value row of the custom form: a variable for a program, a header for an address. */
function PairRows({ pairs, onChange, what }: { pairs: Pair[]; onChange: (p: Pair[]) => void; what: "Variable" | "Header" }) {
  const set = (i: number, patch: Partial<Pair>) => onChange(pairs.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm font-medium text-muted">{what === "Variable" ? "Environment variables" : "Headers"}</p>
      {pairs.map((p, i) => (
        <div key={i} className="flex flex-wrap items-center gap-1.5">
          <Input aria-label={`${what} ${i + 1} name`} className="w-44 font-mono" value={p.key} placeholder={what === "Variable" ? "API_KEY" : "Authorization"} onChange={(e) => set(i, { key: e.target.value })} />
          <Input
            aria-label={`${what} ${i + 1} value`}
            type={p.secret ? "password" : "text"}
            className="min-w-[10rem] flex-1 font-mono"
            value={p.value}
            onChange={(e) => set(i, { value: e.target.value })}
          />
          <Checkbox checked={p.secret} onChange={(v) => set(i, { secret: v })} label="Secret" />
          <IconButton label={`Remove ${what.toLowerCase()} ${i + 1}`} icon={<Trash2 size={13} />} size="sm" onClick={() => onChange(pairs.filter((_, j) => j !== i))} />
        </div>
      ))}
      <Button size="sm" variant="ghost" className="self-start" icon={<Plus size={12} />} onClick={() => onChange([...pairs, { key: "", value: "", secret: false }])}>
        {what === "Variable" ? "Add a variable" : "Add a header"}
      </Button>
    </div>
  );
}

/**
 * Add a server: pick a card, answer what only you know, tick the tools, press Install.
 *
 * What finally runs is each tool's own `mcp add`, never GitPilot rewriting a file that belongs to
 * somebody else's program. Every argument has a field of its own, so nothing is split on spaces
 * and nothing reaches a shell; secret values are masked in every command shown.
 */
export function AddServer({ tools, onChanged }: { tools: ToolStatus[]; onChanged: () => void }) {
  const { notify } = useStore();
  const [chosen, setChosen] = useState<CodingTool[]>(() => tools.filter((t) => t.installed).map((t) => t.tool));
  const [pick, setPick] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  // The custom form.
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"stdio" | "remote">("stdio");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState<string[]>([]);
  const [url, setUrl] = useState("");
  const [pairs, setPairs] = useState<Pair[]>([]);
  // What it would run, and what it did.
  const [showCommands, setShowCommands] = useState(false);
  const [plans, setPlans] = useState<{ label: string; steps: PlanStep[] }[]>([]);
  const [planError, setPlanError] = useState<AppError | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState(false);

  const preset = PRESETS.find((p) => p.id === pick);
  const built = useMemo((): { server: NewMcpServer; missing: string[] } | null => {
    if (preset) return fillPreset(preset, values);
    if (pick !== CUSTOM) return null;
    const server = customServer(name, kind, { command, args, url, pairs });
    const missing = [!name.trim() && "a name", kind === "stdio" ? !command.trim() && "the program" : !url.trim() && "the address"].filter(
      (m): m is string => typeof m === "string",
    );
    return { server, missing };
  }, [preset, pick, values, name, kind, command, args, url, pairs]);

  // A server a tool already has can't be added to it again (the backend refuses too).
  const has = (t: ToolStatus) => !!built && t.servers.some((s) => s.name === built.server.name);
  const targets = tools.filter((t) => chosen.includes(t.tool) && t.installed && !has(t));
  const ready = !!built && built.missing.length === 0 && targets.length > 0;
  const serverKey = built ? JSON.stringify(built.server) : "";

  // The commands, only when asked for, and kept up to date while they're on screen.
  useEffect(() => {
    if (!showCommands || !built || built.missing.length > 0 || targets.length === 0) {
      setPlans([]);
      return;
    }
    let live = true;
    setPlanError(null);
    Promise.all(targets.map(async (t) => ({ label: t.label, steps: await api.extendPlan(t.tool, built.server) })))
      .then((p) => live && setPlans(p))
      .catch((e) => live && setPlanError(toAppError(e)));
    return () => {
      live = false;
    };
    // `targets` is derived from these; serverKey stands for the server's contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCommands, serverKey, chosen.join(","), tools]);

  const choose = (id: string) => {
    setPick(id);
    setValues({});
    setResults([]);
  };

  const install = async () => {
    if (!built) return;
    setBusy(true);
    setResults([]);
    const out: Result[] = [];
    for (const t of targets) {
      try {
        out.push({ tool: t.tool, label: t.label, report: await api.extendMcpAdd(t.tool, built.server) });
      } catch (e) {
        out.push({ tool: t.tool, label: t.label, error: toAppError(e) });
      }
      setResults([...out]);
    }
    setBusy(false);
    const worked = out.filter((r) => r.report?.ok);
    notify(
      worked.length === out.length
        ? { tone: "success", title: `“${built.server.name}” added to ${worked.map((r) => r.label).join(" and ")}` }
        : { tone: "error", title: "Not every tool took it", body: "Each tool's line says what happened." },
    );
    if (worked.length > 0) setValues({});
    onChanged();
  };

  const reports = results.flatMap((r) => (r.report ? [r.report] : []));

  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Servers to add" className="grid grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-2">
        {[...PRESETS, null].map((p) => {
          const id = p ? p.id : CUSTOM;
          const on = pick === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => choose(id)}
              className={cx(
                "flex flex-col items-start gap-0.5 rounded border px-2.5 py-2 text-left transition-colors",
                on ? "border-accent bg-accent-soft" : "border-border hover:border-border-strong hover:bg-surface-2",
              )}
            >
              <span className="flex items-center gap-1.5 text-base font-medium">
                {p?.kind === "remote" ? <Globe size={13} aria-hidden /> : p ? <SquareTerminal size={13} aria-hidden /> : <Wrench size={13} aria-hidden />}
                {p ? p.label : "Custom server"}
              </span>
              <span className="text-sm text-muted">{p ? p.about : "Any program, or the address of a server elsewhere."}</span>
            </button>
          );
        })}
      </div>

      {preset && preset.inputs.length > 0 && (
        <div className="flex flex-col gap-2">
          {preset.inputs.map((i) => (
            <Field key={i.key} label={i.label}>
              {(a) => (
                <div className="flex items-center gap-1.5">
                  <Input
                    {...a}
                    className="flex-1 font-mono"
                    type={i.kind === "secret" ? "password" : "text"}
                    autoComplete="off"
                    placeholder={i.placeholder}
                    value={values[i.key] ?? ""}
                    onChange={(e) => setValues({ ...values, [i.key]: e.target.value })}
                  />
                  {i.kind === "path" && (
                    <Button
                      size="sm"
                      icon={<FolderOpen size={12} />}
                      onClick={() =>
                        void pickFolder(i.label).then((dir) => dir && setValues((v) => ({ ...v, [i.key]: dir })))
                      }
                    >
                      Choose…
                    </Button>
                  )}
                </div>
              )}
            </Field>
          ))}
          {preset.inputs.some((i) => i.kind === "secret") && (
            <p className="text-sm text-muted">Hidden in every command GitPilot shows. The tool itself keeps it in its own file, as it does any key you give it.</p>
          )}
        </div>
      )}

      {pick === CUSTOM && (
        <div className="flex flex-col gap-3">
          <Segmented
            label="Kind of server"
            value={kind}
            onChange={setKind}
            options={[
              { value: "stdio", label: "A program on this computer" },
              { value: "remote", label: "An address (https://…)" },
            ]}
          />
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Name" className="w-44">
              {(a) => <Input {...a} value={name} onChange={(e) => setName(e.target.value)} placeholder="my-server" />}
            </Field>
            {kind === "stdio" ? (
              <Field label="Program" className="w-44">
                {(a) => <Input {...a} value={command} onChange={(e) => setCommand(e.target.value)} placeholder="npx" />}
              </Field>
            ) : (
              <Field label="Address" className="min-w-[18rem] flex-1">
                {(a) => <Input {...a} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/mcp" />}
              </Field>
            )}
          </div>
          {kind === "stdio" && (
            <div className="flex flex-col gap-1.5">
              <p className="text-sm font-medium text-muted">Arguments, one per field</p>
              {args.map((v, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <Input aria-label={`Argument ${i + 1}`} className="flex-1 font-mono" value={v} onChange={(e) => setArgs(args.map((x, j) => (j === i ? e.target.value : x)))} />
                  <IconButton label={`Remove argument ${i + 1}`} icon={<Trash2 size={13} />} size="sm" onClick={() => setArgs(args.filter((_, j) => j !== i))} />
                </div>
              ))}
              <Button size="sm" variant="ghost" className="self-start" icon={<Plus size={12} />} onClick={() => setArgs([...args, ""])}>
                Add an argument
              </Button>
            </div>
          )}
          <PairRows pairs={pairs} onChange={setPairs} what={kind === "stdio" ? "Variable" : "Header"} />
        </div>
      )}

      {built && (
        <>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="text-sm font-medium text-muted">Add it to</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {tools.map((t) => (
                <Checkbox
                  key={t.tool}
                  disabled={!t.installed || has(t)}
                  checked={chosen.includes(t.tool) && t.installed && !has(t)}
                  onChange={(v) => setChosen(v ? [...chosen, t.tool] : chosen.filter((c) => c !== t.tool))}
                  label={
                    <>
                      {t.label}
                      {!t.installed ? <span className="text-muted"> (not installed)</span> : has(t) ? <span className="text-muted"> (already has it)</span> : null}
                    </>
                  }
                />
              ))}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" icon={<Plus size={14} />} onClick={() => void install()} loading={busy} disabled={!ready || busy}>
              Install
            </Button>
            <Button size="sm" variant="ghost" aria-expanded={showCommands} onClick={() => setShowCommands(!showCommands)}>
              {showCommands ? "Hide commands" : "Show commands"}
            </Button>
            {built.missing.length > 0 && <span className="text-sm text-muted">Fill in: {built.missing.join(", ")}.</span>}
            {built.missing.length === 0 && targets.length === 0 && <span className="text-sm text-muted">Tick a tool that’s installed.</span>}
          </div>

          {showCommands && (
            <div className="flex flex-col gap-2">
              {planError && <ErrorNotice error={planError} compact />}
              {plans.map((p) => (
                <Plan key={p.label} steps={p.steps} label={`What GitPilot will run for ${p.label}`} />
              ))}
              {!planError && plans.length === 0 && <p className="text-sm text-muted">The commands appear once everything is filled in.</p>}
            </div>
          )}
        </>
      )}

      {results.length > 0 && (
        <ul className="flex flex-col gap-1" aria-label="What happened, per tool">
          {results.map((r) => {
            const ok = !!r.report?.ok;
            return (
              <li key={r.tool} className="flex flex-col gap-1">
                <span className="flex items-center gap-1.5 text-base">
                  {ok ? <CircleCheck size={14} aria-hidden className="text-success" /> : <CircleX size={14} aria-hidden className="text-danger" />}
                  <span className="font-medium">{r.label}:</span>
                  <span>{ok ? "added" : r.error ? r.error.message : "didn’t take it — what it said is under Show what ran"}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <NextStep steps={reports} />
      <WhatRan steps={reports} />
    </div>
  );
}
