import { AlertTriangle, CircleCheck, CircleX, GitCommitHorizontal, Info } from "lucide-react";
import type { ReactNode } from "react";
import type { AppError } from "@/bindings/AppError";
import type { IntegrateKind } from "@/bindings/IntegrateKind";
import type { IntegratePreview } from "@/bindings/IntegratePreview";
import { ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { plural, relativeTime } from "@/lib/format";

/** How many incoming commits are listed before "and N more". */
const SHOWN = 8;

function Line({ icon, tone, children }: { icon: ReactNode; tone: string; children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-base text-text">
      <span className={`mt-0.5 shrink-0 ${tone}`} aria-hidden>
        {icon}
      </span>
      <span>{children}</span>
    </p>
  );
}

const mono = (s: string) => <span className="font-mono">{s}</span>;

/**
 * What a merge or rebase will do, shown in its confirmation before anything runs: the commits,
 * whether it's a fast-forward, the files that may conflict, and uncommitted changes Git would
 * refuse to work over. Each line has its own icon, so nothing is said by colour alone.
 */
export function IntegratePreviewPanel({
  preview,
  loading,
  error,
  kind,
  other,
}: {
  preview: IntegratePreview | null;
  loading: boolean;
  error: AppError | null;
  kind: IntegrateKind;
  other: string;
}) {
  const p = preview && preview.kind === kind && preview.other === other ? preview : null;
  if (error && !p) return <ErrorNotice error={error} compact />;
  if (!p) {
    return (
      <p className="flex items-center gap-2 text-base text-muted">
        <Spinner label={loading ? "Looking at what will change" : undefined} /> Looking at what will change…
      </p>
    );
  }

  const cur = mono(p.current);
  const oth = mono(p.other);
  const conflictWord = kind === "rebase" ? "may" : "will likely";

  let summary: ReactNode;
  if (p.unrelated) {
    summary = (
      <Line icon={<CircleX size={15} />} tone="text-danger">
        {cur} and {oth} share no history, so Git won't combine them.
      </Line>
    );
  } else if (p.upToDate) {
    summary = (
      <Line icon={<CircleCheck size={15} />} tone="text-success">
        Nothing to do: {kind === "merge" ? <>{cur} already has everything on {oth}.</> : <>{cur} is already on top of {oth}.</>}
      </Line>
    );
  } else if (kind === "merge" && p.ffOnlyRefused) {
    summary = (
      <Line icon={<CircleX size={15} />} tone="text-danger">
        {cur} has {plural(p.otherSide, "commit")} of its own, so this needs a merge commit, and Git is set to allow only fast-forward merges ({mono("merge.ff")} or the
        branch's {mono("mergeOptions")}). Git won't do it: rebase onto {oth} instead, or change that setting.
      </Line>
    );
  } else if (kind === "merge" && !p.fastForward && p.otherSide === 0) {
    summary = (
      <Line icon={<Info size={15} />} tone="text-accent-text">
        {plural(p.total, "commit")} {p.total === 1 ? "comes" : "come"} in from {oth}. {cur} could just move ahead, but Git is set to always make a merge commit ({mono("merge.ff")} or the branch's{" "}
        {mono("mergeOptions")}), so it makes one.
      </Line>
    );
  } else if (kind === "merge") {
    summary = p.fastForward ? (
      <Line icon={<Info size={15} />} tone="text-accent-text">
        A fast-forward: {cur} moves ahead to {oth}, picking up {plural(p.total, "commit")}. No merge commit is made.
      </Line>
    ) : (
      <Line icon={<Info size={15} />} tone="text-accent-text">
        {plural(p.total, "commit")} {p.total === 1 ? "comes" : "come"} in from {oth}. {cur} has {plural(p.otherSide, "commit")} of its own, so Git makes a merge commit.
      </Line>
    );
  } else {
    summary = (
      <Line icon={<Info size={15} />} tone="text-accent-text">
        {plural(p.total, "commit")} on {cur} {p.total === 1 ? "is" : "are"} replayed on top of {plural(p.otherSide, "new commit")} from {oth}, as new commits with new ids.
      </Line>
    );
  }

  const listed = p.commits.slice(0, SHOWN);
  const more = p.total - listed.length;

  return (
    <div className="flex flex-col gap-2.5" aria-label="What will change">
      {summary}

      {!p.upToDate && !p.unrelated && listed.length > 0 && (
        <div>
          <p className="text-sm font-medium text-muted">{kind === "merge" ? `Coming in from ${p.other}` : `Replayed from ${p.current}`}</p>
          <ul className="mt-1 max-h-40 overflow-y-auto rounded border border-border">
            {listed.map((c) => (
              <li key={c.hash} className="flex items-center gap-2 border-b border-border px-2 py-1 text-sm last:border-b-0">
                <GitCommitHorizontal size={13} aria-hidden className="shrink-0 text-faint" />
                <span className="font-mono text-xs text-faint">{c.shortHash}</span>
                <span className="min-w-0 flex-1 truncate text-text" title={c.subject}>
                  {c.subject}
                </span>
                <span className="shrink-0 text-xs text-faint">
                  {c.author} · {relativeTime(c.time)}
                </span>
              </li>
            ))}
          </ul>
          {more > 0 && <p className="mt-1 text-sm text-muted">and {plural(more, "more commit")}.</p>}
          {p.files > 0 && <p className="mt-1 text-sm text-muted">{plural(p.files, "file")} {p.files === 1 ? "changes" : "change"}.</p>}
        </div>
      )}

      {!p.upToDate && !p.unrelated && !p.ffOnlyRefused && !p.fastForward &&
        (p.conflicts === null ? (
          <Line icon={<Info size={15} />} tone="text-muted">
            GitPilot couldn't check for conflicts: that needs Git 2.38 or newer.
          </Line>
        ) : p.conflicts.length === 0 ? (
          <Line icon={<CircleCheck size={15} />} tone="text-success">
            No conflicts expected.
          </Line>
        ) : (
          <div>
            <Line icon={<AlertTriangle size={15} />} tone="text-warning">
              {plural(p.conflicts.length, "file")} changed on both sides and {conflictWord} conflict. Git will stop so you can choose what to keep, or abort.
            </Line>
            <ul className="mt-1 ml-6 flex flex-col gap-0.5">
              {p.conflicts.map((f) => (
                <li key={f} className="truncate font-mono text-sm text-text" title={f}>
                  {f}
                </li>
              ))}
            </ul>
          </div>
        ))}

      {p.blockedBy.length > 0 && (
        <div>
          <Line icon={<CircleX size={15} />} tone="text-danger">
            Git won't start while {kind === "merge" ? "these files have uncommitted changes it would overwrite or have to put in the merge commit" : "you have uncommitted changes"}.
            Commit or stash them first:
          </Line>
          <ul className="mt-1 ml-6 flex flex-col gap-0.5">
            {p.blockedBy.slice(0, 10).map((f) => (
              <li key={f} className="truncate font-mono text-sm text-text" title={f}>
                {f}
              </li>
            ))}
            {p.blockedBy.length > 10 && <li className="text-sm text-muted">and {plural(p.blockedBy.length - 10, "more file")}</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
