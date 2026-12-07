import { useEffect, useState } from "react";
import { Bot, User } from "lucide-react";
import type { AppError } from "@/bindings/AppError";
import type { FileAttribution } from "@/bindings/FileAttribution";
import { ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { cx } from "@/components/ui/cx";
import { api } from "@/lib/api";
import { toAppError } from "@/lib/errors";
import { plural } from "@/lib/format";
import { useStore } from "@/store/AppStore";

/**
 * Who wrote this file, according to the commits behind its lines.
 *
 * Agents sign their work in the commit rather than in the code -- a Co-Authored-By trailer, a
 * "Generated with" line, a bot address -- so that is what this reads. It reports what is written
 * down and nothing more: a repository whose commits carry no such line reads as entirely human,
 * which is the honest answer to the question as asked. It is a credit check, not a detector.
 */
export function AttributionPanel({ path }: { path: string }) {
  const { activeRepo, revision } = useStore();
  const id = activeRepo?.id;
  const [data, setData] = useState<FileAttribution | null>(null);
  const [error, setError] = useState<AppError | null>(null);

  useEffect(() => {
    if (id == null) return;
    let live = true;
    setData(null);
    setError(null);
    api
      .fileAttribution(id, path)
      .then((d) => live && setData(d))
      .catch((e) => live && setError(toAppError(e)));
    return () => {
      live = false;
    };
  }, [id, path, revision]);

  if (error) return <ErrorNotice className="m-3" error={error} />;
  if (!data) return <Spinner label="Reading who wrote each line" />;
  if (data.totalLines === 0) return <p className="p-3 text-base text-muted">This file has no lines to account for.</p>;

  const pct = (n: number) => Math.round((n / data.totalLines) * 100);

  return (
    <div className="flex flex-col gap-3 overflow-auto p-3">
      <div>
        <p className="text-base">
          {data.agentLines === 0 ? (
            <>
              No commit behind this file says an agent had a hand in it. All {plural(data.totalLines, "line")} are
              credited to people.
            </>
          ) : (
            <>
              <strong>{pct(data.agentLines)}%</strong> of this file — {plural(data.agentLines, "line")} of{" "}
              {data.totalLines} — comes from a commit that credits an agent.
            </>
          )}
        </p>
        <p className="mt-0.5 text-sm text-faint">
          Read from the commits, not the code: a trailer, a “Generated with” line or a bot address. Work nobody wrote
          down is counted as a person's.
          {data.truncated && " This file is long, so only the start of it was read."}
        </p>
      </div>

      {/* One bar, in the order the shares are listed. Width is the share; the label says which. */}
      <div className="flex h-2.5 w-full overflow-hidden rounded-sm bg-surface-2" aria-hidden>
        {data.shares.map((s) => (
          <span
            key={`${s.who}-${s.agent}`}
            className={cx("h-full", s.agent ? "bg-conflict" : "bg-accent")}
            style={{ width: `${(s.lines / data.totalLines) * 100}%` }}
          />
        ))}
      </div>

      <ul className="flex flex-col gap-1">
        {data.shares.map((s) => (
          <li key={`${s.who}-${s.agent}`} className="flex items-center gap-2 text-base">
            {s.agent ? (
              <Bot size={15} className="shrink-0 text-conflict" aria-label="An agent" />
            ) : (
              <User size={15} className="shrink-0 text-accent" aria-label="A person" />
            )}
            <span className="min-w-0 flex-1 truncate">{s.who}</span>
            <span className="shrink-0 text-sm text-muted">
              {plural(s.commits, "commit")} · {plural(s.lines, "line")}
            </span>
            <span className="w-10 shrink-0 text-right font-mono text-sm">{pct(s.lines)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
