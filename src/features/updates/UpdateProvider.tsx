import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import type { PastRelease } from "@/bindings/PastRelease";
import type { AppError } from "@/bindings/AppError";
import type { UpdateSupport } from "@/bindings/UpdateSupport";
import { api } from "@/lib/api";
import { isAppError } from "@/lib/errors";
import { embedded } from "@/lib/embed";
import { isMainWindow } from "@/lib/windows";
import { useStore } from "@/store/AppStore";

export type UpdatePhase =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "upToDate"; at: number }
  /** A pre-release the user has asked to hear about: offered as a download, never installed. */
  | { kind: "preview"; release: PastRelease }
  | { kind: "available"; update: Update }
  | { kind: "downloading"; update: Update; done: number; total: number | null }
  | { kind: "installing"; update: Update }
  | { kind: "restartPending"; update: Update }
  | { kind: "error"; error: AppError; update?: Update };

interface Ctx {
  phase: UpdatePhase;
  support: UpdateSupport | null;
  dialogOpen: boolean;
  setDialogOpen: (v: boolean) => void;
  checkNow: (opts?: { silent?: boolean }) => Promise<void>;
  /** Stops offering this one version. The next release asks again. */
  skip: () => Promise<void>;
  install: () => Promise<void>;
  restart: () => Promise<void>;
}

const UpdateCtx = createContext<Ctx | null>(null);

export function useUpdates(): Ctx {
  const c = useContext(UpdateCtx);
  if (!c) throw new Error("useUpdates outside provider");
  return c;
}

const LAST_CHECK = "gp.update.lastCheck";
const DAY = 24 * 60 * 60 * 1000;

function friendly(e: unknown, fallback: string): AppError {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : JSON.stringify(e);
  let message = fallback;
  if (/signature/i.test(raw)) message = "The downloaded update failed its signature check, so it wasn't installed.";
  else if (/network|dns|connect|timed? ?out|error sending request/i.test(raw)) message = "Couldn't reach GitHub to check for updates. Check your internet connection.";
  else if (/404|not found|release json/i.test(raw)) message = "No published update information was found yet.";
  else if (/permission|denied|access/i.test(raw)) message = "The update couldn't be installed because permission was denied.";
  return { kind: "internal", message, detail: raw };
}

export function UpdateProvider({ children }: { children: ReactNode }) {
  const { settings, notify, saveSettings } = useStore();
  const [phase, setPhase] = useState<UpdatePhase>({ kind: "idle" });
  const [support, setSupport] = useState<UpdateSupport | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const busy = useRef(false);
  const startupDone = useRef(false);

  useEffect(() => {
    // Inside another app, that app is what gets updated, and GitPilot with it.
    if (embedded) return;
    api.updateSupport().then(setSupport, () => setSupport(null));
  }, []);

  const checkNow = useCallback(
    async ({ silent = false }: { silent?: boolean } = {}) => {
      if (busy.current) return;
      busy.current = true;
      setPhase({ kind: "checking" });
      try {
        // Arch installs read their own entry in latest.json (the signed pacman package).
        const update = await check({ timeout: 30_000, ...(support?.installKind === "pacman" ? { target: "linux-x86_64-pacman" } : {}) });
        try {
          localStorage.setItem(LAST_CHECK, String(Date.now()));
        } catch {
          /* not remembered */
        }
        if (update) {
          setPhase({ kind: "available", update });
          // A version the user said no to is still shown in Settings, but it never interrupts
          // them again. Asking for it by hand overrides that: they came looking.
          const skipped = silent && update.version === settings?.skippedUpdate;
          if (skipped) setPhase({ kind: "idle" });
          else if (silent) notify({ tone: "info", title: `GitPilot ${update.version} is available`, body: "Open the update notice in the sidebar to see what's new." });
          else setDialogOpen(true);
        } else {
          // The updater plugin only ever sees the newest full release. Somebody who has turned
          // pre-releases on is asking a different question, so it is asked separately -- and
          // answered with a file to run, never an install nobody agreed to.
          const early = settings?.prereleaseUpdates ? await api.updateNewest().catch(() => null) : null;
          if (early && early.version !== settings?.skippedUpdate) {
            setPhase({ kind: "preview", release: early });
            if (silent) notify({ tone: "info", title: `GitPilot ${early.version} is available to try`, body: "A pre-release. Open Settings → Updates to download it." });
          } else {
            setPhase({ kind: "upToDate", at: Date.now() });
            if (!silent) notify({ tone: "success", title: "GitPilot is up to date" });
          }
        }
      } catch (e) {
        const error = friendly(e, "Checking for updates failed.");
        // A failed background check shouldn't interrupt anyone.
        setPhase(silent ? { kind: "idle" } : { kind: "error", error });
      } finally {
        busy.current = false;
      }
    },
    [notify, support, settings?.skippedUpdate, settings?.prereleaseUpdates],
  );

  const skip = useCallback(async () => {
    if (phase.kind !== "available" && phase.kind !== "error" && phase.kind !== "preview") return;
    // A pre-release can be turned down as well: it is offered in the sidebar like any other
    // version, so it has to be dismissible like any other version.
    const version = phase.kind === "preview" ? phase.release.version : phase.update?.version;
    if (!version) return;
    await saveSettings({ skippedUpdate: version });
    setDialogOpen(false);
    setPhase({ kind: "idle" });
    notify({ tone: "info", title: `Staying on this version`, body: `GitPilot won't offer ${version} again. You can install it from Settings whenever you like.` });
  }, [phase, saveSettings, notify]);

  // Background check shortly after startup, at most once a day.
  useEffect(() => {
    // Only the main window checks at startup, so repository windows don't repeat it.
    if (!settings || startupDone.current || !settings.checkForUpdates || !support || support.installKind === "dev" || !isMainWindow()) return;
    startupDone.current = true;
    let last = 0;
    try {
      last = Number(localStorage.getItem(LAST_CHECK)) || 0;
    } catch {
      /* ignore */
    }
    if (Date.now() - last < DAY) return;
    const t = window.setTimeout(() => void checkNow({ silent: true }), 4000);
    return () => window.clearTimeout(t);
  }, [settings, support, checkNow]);

  const install = useCallback(async () => {
    if (phase.kind !== "available" && !(phase.kind === "error" && phase.update)) return;
    const update = phase.kind === "available" ? phase.update : phase.update!;
    if (busy.current) return;
    busy.current = true;
    let done = 0;
    let total: number | null = null;
    setPhase({ kind: "downloading", update, done, total });
    try {
      if (support?.installKind === "pacman") {
        // pacman installs the package (asks for the password); the updater's own installer would use dpkg.
        await api.updateInstallPacman((p) => setPhase(p.total !== null && p.done >= p.total ? { kind: "installing", update } : { kind: "downloading", update, done: p.done, total: p.total }));
      } else {
        await update.downloadAndInstall((ev) => {
          if (ev.event === "Started") {
            total = ev.data.contentLength ?? null;
            setPhase({ kind: "downloading", update, done: 0, total });
          } else if (ev.event === "Progress") {
            done += ev.data.chunkLength;
            setPhase({ kind: "downloading", update, done, total });
          } else if (ev.event === "Finished") {
            setPhase({ kind: "installing", update });
          }
        });
      }
      // On Windows the installer closes GitPilot itself; elsewhere we restart into the new version.
      setPhase({ kind: "restartPending", update });
    } catch (e) {
      setPhase({ kind: "error", error: isAppError(e) ? e : friendly(e, "The update couldn't be installed. GitPilot is unchanged."), update });
    } finally {
      busy.current = false;
    }
  }, [phase, support]);

  const restart = useCallback(async () => {
    await relaunch();
  }, []);

  return (
    <UpdateCtx.Provider value={{ phase, support, dialogOpen, setDialogOpen, checkNow, skip, install, restart }}>
      {children}
    </UpdateCtx.Provider>
  );
}
