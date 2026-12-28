import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { api } from "@/lib/api";
import { toAppError } from "@/lib/errors";
import { openLink } from "@/lib/links";
import { recentErrors } from "@/lib/recentErrors";
import type { Toast } from "@/store/AppStore";

export const USER_GUIDE_URL = "https://github.com/vinayakkam/gitpilot/blob/main/docs/USER_GUIDE.md";
const NEW_ISSUE_URL = "https://github.com/vinayakkam/gitpilot/issues/new";

/** Puts the diagnostics report on the clipboard and says so. */
export async function copyDiagnostics(notify: (t: Omit<Toast, "id">) => void): Promise<void> {
  try {
    const text = await api.diagnosticsReport(recentErrors());
    await writeText(text);
    notify({
      tone: "success",
      title: "Diagnostics copied",
      body: "Paste them into your bug report. Keys, tokens and your home folder are left out.",
      action: { label: "Report a bug", run: () => void openLink(NEW_ISSUE_URL) },
    });
  } catch (e) {
    notify({ tone: "error", title: "Diagnostics weren't copied", error: toAppError(e) });
  }
}
