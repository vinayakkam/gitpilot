import { useCallback, useEffect, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  FileDiff,
  GitCommitHorizontal,
  Monitor,
  Plus,
  ShieldOff,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { Command } from "@/bindings/Command";
import type { DiffMode } from "@/bindings/DiffMode";
import type { FileDiff as FileDiffData } from "@/bindings/FileDiff";
import type { RemoteComputer } from "@/bindings/RemoteComputer";
import type { RemoteDetail } from "@/bindings/RemoteDetail";
import type { RemoteOverview } from "@/bindings/RemoteOverview";
import type { RemoteRepo } from "@/bindings/RemoteRepo";
import type { Reply } from "@/bindings/Reply";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { Field, Input, Select, TextArea } from "@/components/ui/Field";
import { EmptyState, ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { DiffViewer } from "@/features/diff/DiffViewer";
import { api } from "@/lib/api";
import { toAppError } from "@/lib/errors";
import { relativeTime } from "@/lib/format";
import { useStore } from "@/store/AppStore";
import type { AppError } from "@/bindings/AppError";

/**
 * Driving another computer's GitPilot from this one.
 *
 * Everything here is the far machine's own answer: this pane sends one of the same commands the
 * phone app sends and shows what comes back, including the refusals. Which is the point -- the
 * computer at the other end is the only thing that decides what is allowed, so this cannot become
 * a way round the confirmation that happens there.
 */

/** Adding a computer: paste the code it shows, give it a name if you like. */
function AddDialog({ open, onClose, onAdded }: { open: boolean; onClose: () => void; onAdded: (c: RemoteComputer) => void }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  useEffect(() => {
    if (!open) {
      setCode("");
      setName("");
      setError(null);
    }
  }, [open]);

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      onAdded(await api.remoteControlAdd(code, name));
      onClose();
    } catch (e) {
      setError(toAppError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Add a computer"
      description="On the computer you want to drive: Settings → Remote control → Pair a computer. Copy the code it shows and paste it here."
      busy={busy}
      width={520}
      onSubmit={() => void add()}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!code.trim()} onClick={() => void add()}>
            Add
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Field label="Pairing code" hint="The code itself, or the whole link from the QR code.">
          {(p) => (
            <TextArea {...p} rows={3} value={code} onChange={(e) => setCode(e.target.value)} data-autofocus spellCheck={false} />
          )}
        </Field>
        <Field label="Name" hint="Optional. Left empty, GitPilot uses whatever that computer calls itself.">
          {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} placeholder="Workshop PC" />}
        </Field>
        <p className="text-sm text-muted">
          That code is the whole secret: anyone holding it can do what you can. Clear your clipboard afterwards, and
          remove the computer there if you ever lose it.
        </p>
        {error && <ErrorNotice error={error} />}
      </div>
    </Dialog>
  );
}

function CommitDialog({ open, onClose, onCommit }: { open: boolean; onClose: () => void; onCommit: (message: string) => Promise<void> }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) setMessage("");
  }, [open]);
  const go = async () => {
    setBusy(true);
    try {
      await onCommit(message);
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Commit on that computer"
      description="Commits what is staged there. It never stages for you."
      busy={busy}
      onSubmit={() => void go()}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!message.trim()} onClick={() => void go()}>
            Commit
          </Button>
        </>
      }
    >
      <Field label="Message">
        {(p) => <TextArea {...p} rows={4} value={message} onChange={(e) => setMessage(e.target.value)} data-autofocus />}
      </Field>
    </Dialog>
  );
}

/** One row of the far computer's repository list. */
function RepoRow({ repo, active, onOpen }: { repo: RemoteRepo; active: boolean; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active}
      className={`flex w-full flex-col items-start gap-0.5 rounded border px-3 py-2 text-left ${
        active ? "border-accent bg-surface-2" : "border-border hover:bg-surface-2"
      }`}
    >
      <span className="text-base">{repo.name}</span>
      <span className="flex flex-wrap gap-2 text-sm text-faint">
        <span>{repo.branch ?? "no branch"}</span>
        {repo.changed > 0 && <span>{repo.changed} changed</span>}
        {(repo.ahead ?? 0) > 0 && <span>{repo.ahead} to push</span>}
        {(repo.behind ?? 0) > 0 && <span>{repo.behind} to pull</span>}
        {repo.conflicts > 0 && <span className="text-removed">{repo.conflicts} conflicted</span>}
      </span>
    </button>
  );
}

export function ComputersView() {
  const { notify } = useStore();
  const [computers, setComputers] = useState<RemoteComputer[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<RemoteComputer | null>(null);
  const [overview, setOverview] = useState<RemoteOverview | null>(null);
  const [detail, setDetail] = useState<RemoteDetail | null>(null);
  const [diff, setDiff] = useState<{ path: string; data: FileDiffData } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [committing, setCommitting] = useState(false);
  const [diffMode, setDiffMode] = useState<DiffMode>("unified");
  /**
   * The last thing the far computer refused, kept on screen.
   *
   * A toast is the wrong place for this on its own: "someone has to say yes over there" is
   * something you may have to go and act on, and it shouldn't vanish after four seconds.
   */
  const [refusal, setRefusal] = useState<string | null>(null);

  useEffect(() => {
    void api
      .remoteControlList()
      .then((list) => {
        setComputers(list);
        setPicked((p) => p ?? list[0]?.device ?? null);
      })
      .catch((e) => setError(toAppError(e)));
  }, []);

  /** Sends one command and shows whatever the far computer says about it. */
  const ask = useCallback(
    async (command: Command, doing: string): Promise<Reply | null> => {
      if (!picked) return null;
      setBusy(doing);
      setError(null);
      try {
        const reply = await api.remoteControlRun(picked, command);
        if (!reply.ok) {
          // A refusal from the far machine is news, not a failure of this pane: it means someone
          // there has to say yes, or it hasn't been allowed yet. Its own wording is kept.
          setRefusal(reply.message);
          notify({ tone: "error", title: reply.message, body: reply.detail ?? undefined });
          return reply;
        }
        setRefusal(null);
        return reply;
      } catch (e) {
        setError(toAppError(e));
        return null;
      } finally {
        setBusy(null);
      }
    },
    [picked, notify],
  );

  const loadRepos = useCallback(async () => {
    const reply = await ask({ cmd: "list" }, "Asking");
    if (reply?.ok) {
      setOverview(reply.data as RemoteOverview);
      setDetail(null);
      setDiff(null);
    }
  }, [ask]);

  useEffect(() => {
    setOverview(null);
    setDetail(null);
    setDiff(null);
    if (picked) void loadRepos();
    // Only when the chosen computer changes: loadRepos is recreated with it.
  }, [picked, loadRepos]);

  const openRepo = async (repo: RemoteRepo) => {
    const reply = await ask({ cmd: "open", repo: repo.id }, `Opening ${repo.name}`);
    if (reply?.ok) {
      setDetail(reply.data as RemoteDetail);
      setDiff(null);
    }
  };

  const refreshDetail = async () => {
    if (detail) await openRepo(detail);
    else await loadRepos();
  };

  const showDiff = async (path: string, area: string) => {
    if (!detail) return;
    const reply = await ask({ cmd: "diff", repo: detail.id, path, area: area as never }, `Reading ${path}`);
    if (reply?.ok) setDiff({ path, data: reply.data as FileDiffData });
  };

  const act = async (command: Command, doing: string, done: string) => {
    const reply = await ask(command, doing);
    if (reply?.ok) {
      notify({ tone: "success", title: reply.message || done });
      await refreshDetail();
    }
  };

  if (computers === null) return <Spinner label="Looking for linked computers" />;

  if (computers.length === 0) {
    return (
      <>
        <EmptyState
          title="No other computers yet"
          action={
            <Button variant="primary" icon={<Plus size={14} />} onClick={() => setAdding(true)}>
              Add a computer
            </Button>
          }
        >
          <p className="mt-2 max-w-prose text-base text-muted">
            Drive another computer&apos;s GitPilot from here: see its repositories, stage, commit, fetch, pull and push.
            On that computer, turn on Settings → Remote control and choose <em>Pair a computer</em>, then paste the code
            it shows. It works over the same relay the phone app uses, so the two machines don&apos;t have to be on the
            same network — and nothing readable passes through it.
          </p>
        </EmptyState>
        <AddDialog
          open={adding}
          onClose={() => setAdding(false)}
          onAdded={(c) => {
            setComputers((list) => [...(list ?? []), c]);
            setPicked(c.device);
          }}
        />
      </>
    );
  }

  const here = computers.find((c) => c.device === picked) ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <Monitor size={16} className="text-muted" />
        <Select aria-label="Computer" value={picked ?? ""} onChange={(e) => setPicked(e.target.value)}>
          {computers.map((c) => (
            <option key={c.device} value={c.device}>
              {c.name}
            </option>
          ))}
        </Select>
        {here?.lastOk && <span className="text-sm text-faint">Answered {relativeTime(here.lastOk)}</span>}
        <div className="flex-1" />
        {busy && <Spinner size={14} label={busy} />}
        <Button size="sm" variant="ghost" icon={<RefreshCw size={14} />} disabled={!!busy} onClick={() => void refreshDetail()}>
          Refresh
        </Button>
        <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => setAdding(true)}>
          Add a computer
        </Button>
        {here && (
          <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={() => setRemoving(here)}>
            Remove
          </Button>
        )}
      </div>

      {error && <ErrorNotice className="m-4" error={error} />}
      {refusal && (
        <p className="mx-4 mt-3 flex items-start gap-2 rounded border border-border bg-surface-2 px-3 py-2 text-base" role="status">
          <ShieldOff size={15} className="mt-0.5 shrink-0 text-muted" aria-hidden />
          <span>{refusal}</span>
        </p>
      )}

      <div className="flex min-h-0 flex-1">
        <div className="flex w-72 shrink-0 flex-col gap-2 overflow-auto border-r border-border p-3">
          <div className="text-sm text-faint">{overview?.computer ?? here?.name}</div>
          {(overview?.repos ?? []).map((r) => (
            <RepoRow key={r.id} repo={r} active={detail?.id === r.id} onOpen={() => void openRepo(r)} />
          ))}
          {overview && overview.repos.length === 0 && <p className="text-base text-muted">No repositories there.</p>}
        </div>

        <div className="min-w-0 flex-1 overflow-auto p-4">
          {!detail ? (
            <p className="text-base text-muted">Choose a repository to see what has changed on that computer.</p>
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg">{detail.name}</h2>
                <span className="text-base text-muted">{detail.branch ?? "no branch"}</span>
                <div className="flex-1" />
                <Button size="sm" disabled={!!busy} icon={<ArrowDownToLine size={14} />} onClick={() => void act({ cmd: "fetch", repo: detail.id }, "Fetching", "Fetched")}>
                  Fetch
                </Button>
                <Button size="sm" disabled={!!busy} icon={<ArrowDownToLine size={14} />} onClick={() => void act({ cmd: "pull", repo: detail.id }, "Pulling", "Pulled")}>
                  Pull
                </Button>
                <Button size="sm" disabled={!!busy} icon={<ArrowUpFromLine size={14} />} onClick={() => void act({ cmd: "push", repo: detail.id, confirmed: true }, "Pushing", "Pushed")}>
                  Push
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!!busy || detail.files.every((f) => f.area !== "staged")}
                  icon={<GitCommitHorizontal size={14} />}
                  onClick={() => setCommitting(true)}
                >
                  Commit
                </Button>
              </div>

              <section className="flex flex-col gap-1">
                <h3 className="text-base text-muted">Changed files</h3>
                {detail.files.length === 0 && <p className="text-base text-faint">Nothing has changed there.</p>}
                {detail.files.map((f) => (
                  <div key={`${f.area}:${f.path}`} className="flex items-center gap-2 rounded border border-border px-2 py-1">
                    {f.area === "staged" ? (
                      <Check size={14} className="shrink-0 text-added" aria-label="Staged" />
                    ) : (
                      <FileDiff size={14} className="shrink-0 text-muted" aria-label="Not staged" />
                    )}
                    <button type="button" className="min-w-0 flex-1 truncate text-left text-base" onClick={() => void showDiff(f.path, f.area)}>
                      {f.path}
                    </button>
                    {f.conflict && <span className="text-sm text-removed">conflicted</span>}
                    {f.area === "staged" ? (
                      <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void act({ cmd: "unstage", repo: detail.id, paths: [f.path] }, "Unstaging", "Unstaged")}>
                        Unstage
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void act({ cmd: "stage", repo: detail.id, paths: [f.path] }, "Staging", "Staged")}>
                        Stage
                      </Button>
                    )}
                  </div>
                ))}
              </section>

              {diff && (
                <section className="flex min-h-0 flex-col gap-1">
                  <h3 className="text-base text-muted">{diff.path}</h3>
                  <DiffViewer diff={diff.data} mode={diffMode} onModeChange={setDiffMode} highlight={true} />
                </section>
              )}

              <section className="flex flex-col gap-1">
                <h3 className="text-base text-muted">Recent commits</h3>
                {detail.commits.map((c) => (
                  <div key={c.hash} className="flex items-baseline gap-2 text-base">
                    <code className="shrink-0 text-faint">{c.shortHash}</code>
                    <span className="truncate">{c.subject}</span>
                    <span className="shrink-0 text-faint">{relativeTime(c.time)}</span>
                  </div>
                ))}
              </section>
            </div>
          )}
        </div>
      </div>

      <AddDialog
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(c) => {
          setComputers((list) => [...(list ?? []).filter((x) => x.device !== c.device), c]);
          setPicked(c.device);
        }}
      />

      {detail && (
        <CommitDialog
          open={committing}
          onClose={() => setCommitting(false)}
          onCommit={async (message) => {
            await act({ cmd: "commit", repo: detail.id, message }, "Committing", "Committed");
          }}
        />
      )}

      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.name ?? "this computer"}?`}
        confirmLabel="Remove"
        danger
        onConfirm={async () => {
          if (!removing) return;
          await api.remoteControlRemove(removing.device);
          setComputers((list) => (list ?? []).filter((c) => c.device !== removing.device));
          setPicked(null);
          notify({ tone: "success", title: `${removing.name} removed` });
        }}
      >
        Its key is forgotten here and this computer can&apos;t reach it again. That computer keeps its own entry for the
        pairing until you remove it there.
      </ConfirmDialog>
    </div>
  );
}
