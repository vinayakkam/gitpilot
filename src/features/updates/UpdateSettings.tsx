import { useState } from "react";
import { Download, ExternalLink, History } from "lucide-react";
import type { PastRelease } from "@/bindings/PastRelease";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Field";
import { ErrorNotice } from "@/components/ui/Misc";
import { Spinner } from "@/components/ui/Spinner";
import { api } from "@/lib/api";
import { toAppError } from "@/lib/errors";
import { openLink } from "@/lib/links";
import { absoluteTime, relativeTime } from "@/lib/format";
import { useStore } from "@/store/AppStore";
import { useUpdates } from "./UpdateProvider";

function size(bytes: number | null): string {
  if (!bytes) return "";
  const mb = bytes / 1024 / 1024;
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} kB`;
}

/**
 * Going back to a version that worked.
 *
 * GitPilot downloads nothing by itself here and installs nothing: putting an older build over a
 * newer one is the installer's job on every platform it supports, and running a downloaded
 * installer unattended is exactly what GitPilot refuses to do everywhere else. What it does is the
 * tedious part -- knowing which of the eight files on a release page belongs to the way this copy
 * was installed, and handing you that one.
 */
function EarlierVersions() {
  const { notify } = useStore();
  const { support } = useUpdates();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<PastRelease[] | null>(null);
  const [error, setError] = useState<ReturnType<typeof toAppError> | null>(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setRows(await api.updateVersions());
    } catch (e) {
      setError(toAppError(e));
    } finally {
      setLoading(false);
    }
  };

  if (!open) {
    return (
      <Button
        size="sm"
        variant="ghost"
        icon={<History size={14} />}
        onClick={() => {
          setOpen(true);
          void load();
        }}
      >
        Other versions…
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded border border-border p-3">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-base font-medium">Other versions</p>
        <Button size="sm" variant="ghost" onClick={() => void load()} loading={loading}>
          Refresh
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Hide
        </Button>
      </div>
      <p className="text-sm text-muted">
        Move to any published version, forwards or back: if a newer one is worse for you, go back to one that
        worked, and if you are early for a pre-release, it is here too. GitPilot downloads the file for the way this copy
        was installed{support?.installKind ? ` (${support.installKind})` : ""} and leaves installing it to you — nothing is
        replaced behind your back. Your repositories, settings and keys are untouched either way.
      </p>
      {error && <ErrorNotice error={error} />}
      {loading && !rows && <Spinner label="Asking GitHub which versions there are" />}
      {rows?.length === 0 && <p className="text-base text-muted">No published versions were found.</p>}
      <ul className="flex flex-col gap-1">
        {rows?.map((r) => (
          <li key={r.tag} className="flex items-center gap-2 rounded px-2 py-1.5 text-base hover:bg-surface-2">
            <span className="min-w-0 flex-1 truncate">
              {r.name}
              {r.current && <span className="ml-1.5 text-sm text-muted">· running now</span>}
              {r.prerelease && <span className="ml-1.5 text-sm text-muted">· pre-release</span>}
              {r.newer && !r.current && <span className="ml-1.5 text-sm text-muted">· newer than this one</span>}
            </span>
            {r.publishedAt && (
              <span className="shrink-0 text-sm text-muted" title={absoluteTime(Date.parse(r.publishedAt) / 1000)}>
                {relativeTime(Date.parse(r.publishedAt) / 1000)}
              </span>
            )}
            <Button
              size="sm"
              variant="ghost"
              icon={<ExternalLink size={13} />}
              onClick={() => void openLink(r.pageUrl)}
              aria-label={`Open the release page for ${r.name}`}
            >
              Notes
            </Button>
            {r.assetUrl ? (
              <Button
                size="sm"
                disabled={r.current}
                icon={<Download size={13} />}
                title={`${r.assetName} · ${size(r.assetSize)}`}
                onClick={() => {
                  void openLink(r.assetUrl!);
                  notify({ tone: "info", title: `Downloading ${r.assetName}`, body: "Run it once it has downloaded to replace this version." });
                }}
              >
                {r.current ? "Installed" : r.newer ? "Upgrade" : "Go back to this"}
              </Button>
            ) : (
              <span className="shrink-0 text-sm text-faint" title={`This release has no ${support?.installKind ?? "matching"} file`}>
                No file for this install
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function UpdateSettings() {
  const { info, settings, saveSettings } = useStore();
  const { phase, support, checkNow, setDialogOpen } = useUpdates();
  if (!settings) return null;
  const dev = support?.installKind === "dev";

  let status: string;
  switch (phase.kind) {
    case "checking":
      status = "Checking…";
      break;
    case "upToDate":
      status = `You're on the latest version (checked ${relativeTime(phase.at / 1000)}).`;
      break;
    case "available":
    case "downloading":
    case "installing":
      status = `Version ${phase.update.version} is available.`;
      break;
    case "restartPending":
      status = `Version ${phase.update.version} is installed. Restart to use it.`;
      break;
    default:
      status = dev ? "Updates are off in development builds." : "";
  }

  return (
    <>
      <p className="text-base">
        GitPilot {info?.version}
        {status && <span className="text-muted"> · {status}</span>}
      </p>
      {support?.note && <p className="text-sm text-muted">{support.note}</p>}
      <div className="flex gap-2">
        <Button loading={phase.kind === "checking"} disabled={dev} onClick={() => void checkNow()}>
          Check for updates
        </Button>
        {(phase.kind === "available" || phase.kind === "restartPending") && (
          <Button variant="primary" onClick={() => setDialogOpen(true)}>
            {phase.kind === "restartPending" ? "Restart to update" : "See update"}
          </Button>
        )}
      </div>
      {phase.kind === "error" && <ErrorNotice error={phase.error} />}
      {settings.skippedUpdate && (
        <p className="text-sm text-muted">
          You chose to stay on this version rather than take {settings.skippedUpdate}.{" "}
          <button type="button" className="underline" onClick={() => void saveSettings({ skippedUpdate: "" })}>
            Offer it again
          </button>
        </p>
      )}
      <EarlierVersions />
      <Switch
        label="Offer pre-releases"
        description="Counts a beta as a version worth telling you about. GitPilot hands you the file and leaves installing it to you, as it does for any version that isn't the current release."
        checked={settings.prereleaseUpdates}
        disabled={dev}
        onChange={(prereleaseUpdates) => void saveSettings({ prereleaseUpdates })}
      />
      <Switch
        label="Check for updates automatically"
        description="Looks for a new version when GitPilot starts, at most once a day. Nothing is installed without asking you."
        checked={settings.checkForUpdates}
        disabled={dev}
        onChange={(checkForUpdates) => void saveSettings({ checkForUpdates })}
      />
    </>
  );
}
