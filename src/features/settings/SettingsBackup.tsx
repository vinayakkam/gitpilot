import { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { FileDown, FileUp } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api";
import { toAppError } from "@/lib/errors";
import { useStore } from "@/store/AppStore";

/**
 * Export the settings to a file and import them again, here or on another computer. Paired
 * devices, program paths and keys stay behind: they belong to this computer (keys are in its
 * keychain and never in the settings at all).
 */
export function SettingsBackup() {
  const { notify } = useStore();
  const [busy, setBusy] = useState<"export" | "import" | null>(null);

  const doExport = async () => {
    setBusy("export");
    try {
      const path = await api.settingsExport();
      notify({ tone: "success", title: "Settings exported", body: path, action: { label: "Copy path", run: () => void writeText(path) } });
    } catch (e) {
      notify({ tone: "error", title: "Settings weren't exported", error: toAppError(e) });
    } finally {
      setBusy(null);
    }
  };

  const doImport = async () => {
    const f = await open({ multiple: false, directory: false, title: "Choose a GitPilot settings file", filters: [{ name: "GitPilot settings", extensions: ["json"] }] });
    if (typeof f !== "string") return;
    setBusy("import");
    try {
      // The backend tells every window ("settings-changed"), this one included.
      await api.settingsImport(f);
      notify({ tone: "success", title: "Settings imported" });
    } catch (e) {
      notify({ tone: "error", title: "Settings weren't imported", error: toAppError(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <p className="text-base text-muted">
        Save your preferences to a file, to keep a copy or to set up another computer the same way. Paired phones and computers, program paths and
        keys aren't included, and importing leaves this computer's own ones as they are.
      </p>
      <div className="flex gap-2">
        <Button size="sm" icon={<FileDown size={14} />} loading={busy === "export"} disabled={busy !== null} onClick={() => void doExport()}>
          Export settings
        </Button>
        <Button size="sm" icon={<FileUp size={14} />} loading={busy === "import"} disabled={busy !== null} onClick={() => void doImport()}>
          Import settings…
        </Button>
      </div>
    </>
  );
}
