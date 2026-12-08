import { ArrowUpCircle, FlaskConical } from "lucide-react";
import { cx } from "@/components/ui/cx";
import { Tooltip } from "@/components/ui/Tooltip";
import { useStore } from "@/store/AppStore";
import { useUpdates } from "./UpdateProvider";

/** Sidebar notice shown when a newer version is ready. */
export function UpdateNotice({ collapsed }: { collapsed: boolean }) {
  const { phase, setDialogOpen } = useUpdates();
  const { openSettings } = useStore();
  const update =
    phase.kind === "available" || phase.kind === "downloading" || phase.kind === "installing" || phase.kind === "restartPending" ? phase.update : null;
  // A pre-release is never installed in place, so it leads to Settings -> Updates, where the
  // file for this kind of install is handed over and running it stays the user's decision.
  const preview = phase.kind === "preview" ? phase.release : null;
  if (!update && !preview) return null;
  const label = preview
    ? `Try ${preview.version}`
    : phase.kind === "restartPending"
      ? "Restart to update"
      : `Update to ${update!.version}`;
  const btn = (
    <button
      type="button"
      onClick={() => (preview ? openSettings("updates") : setDialogOpen(true))}
      aria-label={preview ? `${label} (a pre-release)` : label}
      className={cx(
        "flex h-[30px] w-full items-center gap-2.5 rounded bg-accent-soft px-2 text-base font-medium text-accent-text hover:bg-selection",
        collapsed && "justify-center px-0",
      )}
    >
      {preview ? <FlaskConical size={16} /> : <ArrowUpCircle size={16} />}
      {!collapsed && <span className="truncate">{label}</span>}
    </button>
  );
  return collapsed ? <Tooltip content={preview ? `${label} · a pre-release` : label}>{btn}</Tooltip> : btn;
}
