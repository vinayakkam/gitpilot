import { useCallback, useEffect, useState } from "react";
import { ShieldQuestion, Smartphone } from "lucide-react";
import type { Decision } from "@/bindings/Decision";
import type { PendingApproval } from "@/bindings/PendingApproval";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { api } from "@/lib/api";
import { useStore } from "@/store/AppStore";

/**
 * The question a paired device's command raises on this computer.
 *
 * Mounted once for the whole app rather than inside Settings, because the phone can ask at any
 * moment and the user is unlikely to be sitting on the Remote control pane when it does. The
 * backend refuses the command on its own after half a minute, so this never blocks anything
 * permanently: closing the dialog is simply not answering, which means no.
 */
export function RemoteApprovals() {
  const { notify } = useStore();
  const [queue, setQueue] = useState<PendingApproval[]>([]);

  const drop = useCallback((id: string) => {
    setQueue((q) => q.filter((p) => p.id !== id));
  }, []);

  useEffect(() => {
    let stop = false;
    // A question that was asked while this window was starting up is still waiting.
    void api
      .remoteApprovals()
      .then((pending) => {
        if (!stop) setQueue(pending);
      })
      .catch(() => {});

    const subscriptions = [
      api.onRemoteApproval((p) => setQueue((q) => (q.some((x) => x.id === p.id) ? q : [...q, p]))),
      api.onRemoteApprovalDone((id) => drop(id)),
    ];
    return () => {
      stop = true;
      for (const s of subscriptions) void s.then((off) => off());
    };
  }, [drop]);

  const asked = queue[0];

  const answer = async (decision: Decision) => {
    if (!asked) return;
    drop(asked.id);
    const inTime = await api.remoteApprovalAnswer(asked.id, decision).catch(() => false);
    if (!inTime) {
      notify({ tone: "error", title: "Too late", body: `${asked.deviceName} stopped waiting for an answer.` });
    } else if (decision === "always") {
      notify({ tone: "success", title: `${asked.deviceName} may do that from now on`, body: "Change it in Settings → Remote control." });
    }
  };

  if (!asked) return null;

  return (
    <Dialog
      open
      // Closing without answering is a refusal, and the device is told so.
      onClose={() => void answer("refuse")}
      title={asked.asking}
      description={
        <span className="flex items-center gap-1.5">
          <Smartphone size={14} className="text-muted" />
          {asked.repo ? `${asked.deviceName} · ${asked.repo}` : asked.deviceName}
        </span>
      }
      width={460}
      footer={
        <>
          <Button variant="ghost" onClick={() => void answer("refuse")}>
            No
          </Button>
          <Button variant="secondary" onClick={() => void answer("always")}>
            Always allow
          </Button>
          <Button variant="primary" data-autofocus onClick={() => void answer("once")}>
            Allow once
          </Button>
        </>
      }
    >
      <div className="flex gap-3 text-base text-muted">
        <ShieldQuestion size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden />
        <p>
          This came from a phone, not from this computer. If you weren&apos;t expecting it, say no — and remove the phone
          in Settings → Remote control. If nobody answers, it is refused.
        </p>
      </div>
    </Dialog>
  );
}
