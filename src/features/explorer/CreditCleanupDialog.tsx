import { useEffect, useMemo, useState } from "react";
import { Bot, Eraser } from "lucide-react";
import type { CreditedCommit } from "@/bindings/CreditedCommit";
import { Button } from "@/components/ui/Button";
import { cx } from "@/components/ui/cx";
import { Dialog } from "@/components/ui/Dialog";
import { Checkbox, Select } from "@/components/ui/Field";
import { EmptyState, ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { api } from "@/lib/api";
import { plural, relativeTime } from "@/lib/format";
import { useAsync } from "@/lib/useAsync";
import { useIntegrate } from "@/lib/useIntegrate";
import { useStore } from "@/store/AppStore";

type Range = "unpushed" | "branch";

/**
 * Takes the agent credit lines back out of commit messages.
 *
 * GitPilot can tell you an agent is credited for part of a file ("Who wrote it"); this is how
 * you change your mind about saying so. Only the credit lines go -- the changes, the author,
 * the dates and every other trailer are left exactly as they were, `Signed-off-by` included,
 * because that one is a statement of responsibility rather than a credit.
 *
 * It is still history rewriting, so it goes down the same road as editing commits by hand: the
 * branch is backed up first, the working tree has to be clean, and commits that are already
 * pushed need a second yes.
 */
export function CreditCleanupDialog({ onClose }: { onClose: () => void }) {
  const { activeRepo, status } = useStore();
  const id = activeRepo?.id;
  const upstream = status?.branch.upstream ?? null;
  const [range, setRange] = useState<Range>(upstream ? "unpushed" : "branch");
  const base = range === "unpushed" ? upstream : null;

  const sweep = useAsync(() => api.creditScan(id!, base), [id, base], id != null);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set());
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const integrate = useIntegrate();

  // Everything cleanable is chosen to begin with: the usual answer is "all of them".
  useEffect(() => {
    const ok = (sweep.data?.commits ?? []).filter((c) => !c.wouldEmpty);
    setChosen(new Set(ok.map((c) => c.hash)));
    setAck(false);
  }, [sweep.data]);

  const commits = useMemo(() => sweep.data?.commits ?? [], [sweep.data]);
  const pushed = useMemo(() => commits.some((c) => chosen.has(c.hash) && c.pushed), [commits, chosen]);
  const merges = sweep.data?.hasMerge ?? false;
  const dirty = (status?.files ?? []).some((f) => f.area !== "untracked");
  const lines = commits.filter((c) => chosen.has(c.hash)).reduce((n, c) => n + c.removed.length, 0);

  const toggle = (hash: string) =>
    setChosen((cur) => {
      const next = new Set(cur);
      if (next.has(hash)) next.delete(hash);
      else next.add(hash);
      return next;
    });

  const run = async () => {
    if (!id || chosen.size === 0) return;
    setBusy(true);
    const ok = await integrate(
      "Remove agent credits",
      async () => void (await api.creditStrip(id, base, [...chosen], pushed)),
      `Cleaned ${plural(chosen.size, "commit")}. A backup was saved under Branches → Recover.`,
    );
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      busy={busy}
      width={800}
      title="Remove agent credits"
      description="Takes “Co-Authored-By” and “Generated with” lines for coding agents out of commit messages. The changes, authors and dates don't move, and a backup is saved first."
      onSubmit={run}
      footer={
        <>
          {commits.length > 0 && (
            <span className="mr-auto text-sm text-muted">
              {plural(chosen.size, "commit")} · {plural(lines, "line")} to remove
            </span>
          )}
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            icon={<Eraser size={14} />}
            loading={busy}
            disabled={chosen.size === 0 || merges || dirty || (pushed && !ack)}
          >
            Remove the credits
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <label htmlFor="credit-range" className="text-base">
            Look at
          </label>
          <div className="w-72">
            <Select id="credit-range" value={range} onChange={(e) => setRange(e.target.value as Range)} disabled={!upstream}>
              {upstream && <option value="unpushed">Commits not yet on {upstream}</option>}
              <option value="branch">Every commit on this branch</option>
            </Select>
          </div>
          {range === "branch" && (
            <span className="text-sm text-warning">Rewrites the whole branch, including commits others may have.</span>
          )}
        </div>

        {sweep.loading && !sweep.data ? (
          <div className="flex justify-center p-6">
            <Spinner />
          </div>
        ) : sweep.error ? (
          <ErrorNotice error={sweep.error} />
        ) : commits.length === 0 ? (
          <EmptyState icon={<Bot size={22} />} title="No agent credits here">
            {sweep.data?.scanned === 0
              ? "There are no commits in this range."
              : `Nothing in ${plural(sweep.data?.scanned ?? 0, "commit")} credits an agent, so there is nothing to remove.`}
          </EmptyState>
        ) : (
          <>
            {merges && (
              <ErrorNotice
                error={{
                  kind: "invalidInput",
                  message: "This range includes a merge, and rewriting across merges isn't supported. Choose the narrower range.",
                  detail: null,
                }}
              />
            )}
            {dirty && (
              <ErrorNotice
                error={{
                  kind: "invalidInput",
                  message: "Commit or stash your changes first, so they can't get mixed into the rewritten commits.",
                  detail: null,
                }}
              />
            )}
            <ol className="max-h-[48vh] overflow-y-auto rounded border border-border">
              {commits.map((c) => (
                <CreditRow key={c.hash} commit={c} on={chosen.has(c.hash)} onToggle={() => toggle(c.hash)} />
              ))}
            </ol>
            {pushed && (
              <div className="rounded border border-warning/30 bg-warning-bg p-2.5 text-sm">
                <Checkbox
                  checked={ack}
                  onChange={setAck}
                  label="Some of these are already pushed. I understand I'll need to push with force (with lease), and anyone else with the branch will have to reconcile."
                />
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

function CreditRow({ commit, on, onToggle }: { commit: CreditedCommit; on: boolean; onToggle: () => void }) {
  const blocked = commit.wouldEmpty;
  return (
    <li className={cx("border-b border-border px-2.5 py-2 last:border-b-0", blocked && "opacity-60")}>
      <div className="flex items-center gap-2.5">
        <Checkbox
          checked={on && !blocked}
          disabled={blocked}
          onChange={onToggle}
          label={`Clean ${commit.shortHash}`}
          labelHidden
        />
        <span className="font-mono text-xs text-faint">{commit.shortHash}</span>
        <span className="min-w-0 flex-1 truncate text-base">{commit.subject}</span>
        {commit.pushed && <span className="shrink-0 text-xs text-warning">pushed</span>}
        <span className="shrink-0 text-xs text-faint">{relativeTime(commit.time)}</span>
      </div>
      <ul className="mt-1 ml-7 flex flex-col gap-0.5">
        {commit.removed.map((line, i) => (
          <li key={i} className="truncate font-mono text-xs text-removed line-through" title={line}>
            {line}
          </li>
        ))}
      </ul>
      {blocked && (
        <p className="mt-1 ml-7 text-xs text-warning">
          This commit's message is nothing but the credit, so removing it would leave no message at all. Edit it by
          hand from History instead.
        </p>
      )}
    </li>
  );
}
