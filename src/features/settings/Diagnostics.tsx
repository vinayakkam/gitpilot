import { useState } from "react";
import { BookOpen, ClipboardCopy } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { openLink } from "@/lib/links";
import { useStore } from "@/store/AppStore";
import { USER_GUIDE_URL, copyDiagnostics } from "./copyDiagnostics";

/** The user guide, and a report to paste into a bug report. */
export function Diagnostics() {
  const { notify } = useStore();
  const [busy, setBusy] = useState(false);

  return (
    <>
      <p className="text-base text-muted">
        Copy diagnostics puts GitPilot's version, your system, Git's version, a summary of your settings and the last errors shown on the clipboard,
        for a bug report. Keys, tokens, file contents and your home folder are never included.
      </p>
      <div className="flex gap-2">
        <Button size="sm" icon={<BookOpen size={14} />} onClick={() => void openLink(USER_GUIDE_URL)}>
          User guide
        </Button>
        <Button
          size="sm"
          icon={<ClipboardCopy size={14} />}
          loading={busy}
          onClick={() => {
            setBusy(true);
            void copyDiagnostics(notify).finally(() => setBusy(false));
          }}
        >
          Copy diagnostics
        </Button>
      </div>
    </>
  );
}
