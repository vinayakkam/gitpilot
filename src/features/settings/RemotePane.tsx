import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, Copy, Loader2, Monitor, QrCode, ShieldOff, Smartphone, Trash2, Wifi, WifiOff, X } from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import type { Pairing } from "@/bindings/Pairing";
import type { Need } from "@/bindings/Need";
import type { RemoteAllow } from "@/bindings/RemoteAllow";
import type { RemoteActivity } from "@/bindings/RemoteActivity";
import type { RemoteDevice } from "@/bindings/RemoteDevice";
import type { RemoteStatus } from "@/bindings/RemoteStatus";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog, Dialog } from "@/components/ui/Dialog";
import { Checkbox, Field, Input, Switch } from "@/components/ui/Field";
import { ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { api } from "@/lib/api";
import { toAppError } from "@/lib/errors";
import { relativeTime } from "@/lib/format";
import { encodeQr, qrPath } from "@/lib/qr";
import { useStore } from "@/store/AppStore";
import type { AppError } from "@/bindings/AppError";
import { Group, PaneHeader } from "./parts";

/** The QR code itself: one SVG path, so it stays sharp at any size and needs no canvas. */
function QrCodeImage({ text }: { text: string }) {
  const grid = encodeQr(text);
  const size = grid.length;
  return (
    <svg
      viewBox={`-2 -2 ${size + 4} ${size + 4}`}
      className="h-56 w-56 rounded bg-white p-1"
      role="img"
      aria-label="Pairing code. Point your phone's camera at it."
      shapeRendering="crispEdges"
    >
      <rect x={-2} y={-2} width={size + 4} height={size + 4} fill="#fff" />
      <path d={qrPath(grid)} fill="#000" />
    </svg>
  );
}

/**
 * Pairing, for a phone or for another computer.
 *
 * The two differ only in how the key is carried across: a phone reads the QR code with its camera,
 * a computer has the code pasted into it. Everything else -- the key, the channel, what the device
 * is allowed to do -- is the same, because the far end of a pairing is not something this computer
 * can tell apart anyway.
 *
 * What a device may do is chosen here rather than left to the first time it asks, because a device
 * that will be used while nobody is sitting at this machine would otherwise have nobody to answer.
 */
function PairDialog({
  open,
  kind,
  onClose,
  onPaired,
}: {
  open: boolean;
  kind: "phone" | "computer";
  onClose: () => void;
  onPaired: (s: RemoteStatus) => void;
}) {
  const { notify } = useStore();
  const [name, setName] = useState("");
  // A new device starts able to look but not to touch, matching the backend's defaults.
  const [allow, setAllow] = useState<RemoteAllow>(FRESH_ALLOW);
  const [pairing, setPairing] = useState<Pairing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    if (!open) {
      setName("");
      setAllow(FRESH_ALLOW);
      setPairing(null);
      setError(null);
      setSeen(false);
    }
  }, [open]);

  // While the code is on screen, check often: the phone says hello as soon as it is scanned.
  useEffect(() => {
    if (!pairing || seen) return;
    let stop = false;
    const tick = async () => {
      await api.remotePollNow().catch(() => 0);
      const status = await api.remoteStatus().catch(() => null);
      const device = status?.devices.find((d) => d.id === pairing.device);
      if (stop) return;
      if (status && device?.lastSeen) {
        setSeen(true);
        onPaired(status);
        notify({ tone: "success", title: `${device.name} is paired` });
      }
    };
    const timer = setInterval(() => void tick(), 2000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [pairing, seen, onPaired, notify]);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      setPairing(await api.remotePairStart(name.trim(), allow));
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
      title={pairing ? (kind === "phone" ? "Scan this with your phone" : "Paste this into the other computer") : kind === "phone" ? "Pair a phone" : "Pair a computer"}
      width={kind === "phone" ? 420 : 520}
      footer={
        <>
          <Button onClick={onClose}>{seen ? "Done" : "Cancel"}</Button>
          {!pairing && (
            <Button variant="primary" disabled={!name.trim() || busy} onClick={() => void start()}>
              {busy ? <Spinner size={14} /> : "Show the code"}
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!pairing && (
          <>
            <p className="text-base text-muted">
              {kind === "phone"
                ? "GitPilot will show a code. Point your phone's normal camera at it and open the link it offers — there's nothing to install, and no account or password anywhere."
                : "GitPilot will show a code. Paste it into Computers → Add on the other computer, and it can drive this one from anywhere."}
            </p>
            <Field label={kind === "phone" ? "What do you call this phone?" : "What do you call that computer?"}>
              {(p) => (
                <Input
                  {...p}
                  autoFocus
                  value={name}
                  maxLength={60}
                  placeholder={kind === "phone" ? "Pixel" : "Laptop"}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && name.trim() && void start()}
                />
              )}
            </Field>
            <fieldset className="flex flex-col gap-1.5">
              <legend className="text-sm font-medium text-text">What may it do without asking?</legend>
              <p className="text-sm text-faint">
                Reading is always allowed. Leave a box unticked and GitPilot asks on this computer the first time —
                which only works if someone is here to answer.
              </p>
              {PERMISSIONS.map((perm) => (
                <Checkbox
                  key={perm.need}
                  className="text-sm"
                  checked={allowedFor(allow, perm.need)}
                  onChange={(v) => setAllow((a) => ({ ...a, [perm.need]: v }))}
                  label={<span title={perm.hint}>{perm.label}</span>}
                />
              ))}
            </fieldset>
            {error && <ErrorNotice error={error} />}
          </>
        )}

        {pairing && (
          <div className="flex flex-col items-center gap-3">
            {kind === "phone" ? (
              <QrCodeImage text={pairing.url} />
            ) : (
              <div className="flex w-full flex-col gap-2">
                <code className="selectable max-h-24 overflow-auto rounded border border-border bg-surface-2 p-2 text-sm break-all">
                  {pairing.url}
                </code>
                <div>
                  <Button
                    size="sm"
                    icon={<Copy size={13} />}
                    onClick={() =>
                      void writeText(pairing.url).then(() => notify({ tone: "success", title: "Pairing code copied" }))
                    }
                  >
                    Copy the code
                  </Button>
                </div>
              </div>
            )}
            <p className="text-center text-base text-muted">
              {kind === "phone"
                ? "The code holds this phone's key, so keep it on your screen only while you're scanning it."
                : "That code is the whole secret: anyone holding it can do what this pairing allows. Paste it once, then clear your clipboard."}
            </p>
            <p className="flex items-center gap-2 text-base" aria-live="polite">
              {seen ? (
                <>
                  <Check size={15} className="text-added" /> {pairing.name} is paired.
                </>
              ) : (
                <>
                  <Loader2 size={15} className="animate-spin text-muted" /> Waiting for {pairing.name}…
                </>
              )}
            </p>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** The commands a device has to be allowed, in the order they appear on the row. */
/**
 * One switch per kind of command, in the order the backend lists them: what a device reads
 * before what it writes. Remote control is for when you are not at the desk, so a device you
 * trust can be allowed everything and never asked again, and a device you lent someone can be
 * cut back to the repository list.
 */
/** What a device starts with: able to look, not to touch. The backend defaults to the same. */
const FRESH_ALLOW: RemoteAllow = { read: true, diff: true, stage: true, fetch: true, commit: false, pull: false, push: false };

const PERMISSIONS: { need: Need; label: string; hint: string }[] = [
  { need: "read", label: "See repositories", hint: "List the repositories and open one, with its branch and what has changed" },
  { need: "diff", label: "See changes", hint: "Look at one file's changes. Files that look like keys or .env are never sent" },
  { need: "stage", label: "Stage", hint: "Stage and unstage files" },
  { need: "fetch", label: "Fetch", hint: "Fetch from a remote, which changes nothing in your files" },
  { need: "commit", label: "Commit", hint: "Commit what has been staged" },
  { need: "pull", label: "Pull", hint: "Pull, which changes the files on this computer" },
  { need: "push", label: "Push", hint: "Push to a remote, where other people can see it" },
];

/** The three that put a question on this computer when they are off; the rest just refuse. */
const ASKS: Need[] = ["commit", "pull", "push"];

const allowedFor = (allow: RemoteDevice["allow"], need: Need): boolean => allow[need] ?? false;

function DeviceRow({
  device,
  onRemove,
  onAllow,
}: {
  device: RemoteDevice;
  onRemove: (d: RemoteDevice) => void;
  onAllow: (d: RemoteDevice, need: Need, allowed: boolean) => void;
}) {

  return (
    <div className="flex flex-col gap-2 rounded border border-border px-3 py-2">
      <div className="flex items-center gap-3">
        <Smartphone size={16} className="shrink-0 text-muted" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-base">{device.name}</div>
          <div className="text-sm text-faint">
            {device.lastSeen ? `Last used ${relativeTime(device.lastSeen)}` : "Waiting for this phone to connect"}
          </div>
        </div>
        <Button size="sm" variant="ghost" onClick={() => onRemove(device)} aria-label={`Remove ${device.name}`}>
          <Trash2 size={14} /> Remove
        </Button>
      </div>
      <fieldset className="border-t border-border pt-2 pl-7">
        <legend className="sr-only">What {device.name} may do</legend>
        <p className="mb-1.5 text-sm text-faint">
          What this device may do. Unticking one of the last three means GitPilot asks you here instead; unticking any of
          the others refuses it outright.
        </p>
        <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
          {PERMISSIONS.map((p) => (
            <Checkbox
              key={p.need}
              className="text-sm"
              checked={allowedFor(device.allow, p.need)}
              onChange={(v) => onAllow(device, p.need, v)}
              label={
                <span title={ASKS.includes(p.need) && !allowedFor(device.allow, p.need) ? `${p.hint}. Off, so GitPilot asks you here first` : p.hint}>
                  {p.label}
                  {/* Hidden from the name on purpose: the checkbox is still "Push", and the
                      sentence above the grid says what unticking one of these three means. */}
                  {ASKS.includes(p.need) && !allowedFor(device.allow, p.need) && (
                    <span aria-hidden className="ml-1 text-faint">
                      (asks)
                    </span>
                  )}
                </span>
              }
            />
          ))}
        </div>
      </fieldset>
    </div>
  );
}

/** Icon and colour for one outcome. Never colour on its own. */
function Outcome({ outcome }: { outcome: string }) {
  if (outcome === "ok") return <Check size={14} className="shrink-0 text-added" aria-label="Done" />;
  if (outcome === "refused") return <ShieldOff size={14} className="shrink-0 text-muted" aria-label="Refused" />;
  if (outcome === "limited") return <AlertTriangle size={14} className="shrink-0 text-warning" aria-label="Too many" />;
  return <X size={14} className="shrink-0 text-removed" aria-label="Failed" />;
}

function ActivityLog() {
  const { run } = useStore();
  const [rows, setRows] = useState<RemoteActivity[] | null>(null);

  const load = useCallback(async () => {
    setRows(await api.remoteActivity(100).catch(() => []));
  }, []);

  useEffect(() => {
    void load();
    // The loop runs while this pane is open, so the list keeps itself current.
    const off = api.onRemoteActivity(() => void load());
    return () => void off.then((stop) => stop());
  }, [load]);

  if (!rows) return <Spinner size={14} />;
  if (rows.length === 0) return <p className="text-base text-muted">Nothing yet.</p>;

  return (
    <>
      <ul className="flex max-h-72 flex-col gap-1 overflow-auto" aria-label="What your phones did">
        {rows.map((r) => (
          <li key={r.id} className="flex items-baseline gap-2 text-base">
            <Outcome outcome={r.outcome} />
            <span className="shrink-0 text-faint" title={new Date(r.at * 1000).toLocaleString()}>
              {relativeTime(r.at)}
            </span>
            <span className="shrink-0 text-muted">{r.deviceName}</span>
            <span className="shrink-0">{r.command}</span>
            {r.repo && <span className="shrink-0 text-muted">{r.repo}</span>}
            <span className="truncate text-faint" title={r.message}>
              {r.message}
            </span>
          </li>
        ))}
      </ul>
      <div>
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            void run("Clear the log", async () => {
              await api.remoteActivityClear();
              await load();
            })
          }
        >
          Clear the log
        </Button>
      </div>
    </>
  );
}

export function RemotePane() {
  const { notify, run } = useStore();
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [pairing, setPairing] = useState<"phone" | "computer" | null>(null);
  const [removing, setRemoving] = useState<RemoteDevice | null>(null);
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    try {
      setStatus(await api.remoteStatus());
      setError(null);
    } catch (e) {
      setError(toAppError(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (enabled: boolean) => {
    try {
      setStatus(await api.remoteEnable(enabled));
    } catch (e) {
      setError(toAppError(e));
    }
  };

  const test = async () => {
    setChecking(true);
    try {
      const fresh = await api.remoteStatus();
      setStatus(fresh);
      notify(
        fresh.relayOk
          ? { tone: "success", title: "The relay is reachable" }
          : { tone: "error", title: "The relay didn't answer", body: fresh.relayError ?? undefined },
      );
    } finally {
      setChecking(false);
    }
  };

  const allowDevice = (device: RemoteDevice, need: Need, allowed: boolean) => {
    void run(allowed ? `Allow ${need}` : `Stop allowing ${need}`, async () =>
      setStatus(await api.remoteDeviceAllow(device.id, need, allowed)),
    );
  };

  const devices = status?.devices ?? [];

  return (
    <>
      <PaneHeader
        title="Remote control"
        description="See your repositories from your phone and fetch, pull, push, stage and commit — from anywhere, with GitPilot left running on this computer."
      />

      <Group title="Turn it on">
        <Switch
          label="Let a paired phone control GitPilot"
          description="Off by default. Nothing is contacted until you turn this on and pair a phone."
          checked={status?.enabled ?? false}
          onChange={(v) => void toggle(v)}
        />
        {error && <ErrorNotice error={error} />}
        {status?.enabled && (
          <div className="flex items-center gap-2 text-base">
            {status.relayOk ? (
              <>
                <Wifi size={15} className="text-added" />
                <span className="text-muted">Connected to {status.relayBase.replace(/^https?:\/\//, "")}</span>
              </>
            ) : (
              <>
                <WifiOff size={15} className="text-removed" />
                <span className="text-muted">{status.relayError ?? "Checking the connection…"}</span>
              </>
            )}
            <Button size="sm" variant="ghost" disabled={checking} onClick={() => void test()}>
              {checking ? <Spinner size={13} /> : "Test the connection"}
            </Button>
          </div>
        )}
      </Group>

      <Group
        title="Paired devices"
        description="Phones and other computers. Each has its own key, and removing one stops it immediately."
      >
        {devices.length === 0 && <p className="text-base text-muted">Nothing paired yet.</p>}
        <div className="flex flex-col gap-2">
          {devices.map((d) => (
            <DeviceRow key={d.id} device={d} onRemove={setRemoving} onAllow={allowDevice} />
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => setPairing("phone")}>
            <QrCode size={15} /> Pair a phone
          </Button>
          <Button onClick={() => setPairing("computer")}>
            <Monitor size={15} /> Pair a computer
          </Button>
        </div>
      </Group>

      <Group
        title="What your phones did"
        description="Every command a paired device sent, and what came of it. The command and the repository, never what was in them."
      >
        <ActivityLog />
      </Group>

      <Group title="What a phone can do">
        <ul className="flex list-disc flex-col gap-1 pl-5 text-base text-muted">
          <li>See your repositories, what's changed, and recent commits.</li>
          <li>Look at one file's changes. Files that look like keys or .env are never sent.</li>
          <li>Stage and unstage files.</li>
          <li>Commit, pull and push — each one asked for on this computer the first time.</li>
        </ul>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-base text-muted">
          <li>It can never force push, discard your work, or change these settings.</li>
          <li>Nobody at the computer to answer means no, never "later".</li>
          <li>Messages are locked with a key that only this computer and the phone have.</li>
          <li>GitPilot has to be running here for any of it to work.</li>
        </ul>
      </Group>

      <PairDialog
        open={!!pairing}
        kind={pairing ?? "phone"}
        onClose={() => {
          setPairing(null);
          void load();
        }}
        onPaired={setStatus}
      />

      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.name ?? "this phone"}?`}
        confirmLabel="Remove"
        danger
        onConfirm={async () => {
          if (!removing) return;
          await run("Remove phone", async () => setStatus(await api.remoteDeviceRemove(removing.id)), {
            success: `${removing.name} removed`,
            rethrow: true,
          });
        }}
      >
        Its key is forgotten and it can't reach this computer again. You can pair it again later.
      </ConfirmDialog>
    </>
  );
}
