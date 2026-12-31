// GitPilot inside another app, as Dewim shows it in a tab (see src-tauri/src/embed.rs).
//
// The page runs in a frame of that app's window, opened as
// `index.html?embed&repo=<folder>&section=<section>&theme=<dark|light>`. Tauri's bridge to the
// backend is set up in the app's own page, and the frame has the same origin, so GitPilot uses
// that one. Commands then go to the plugin "gitpilot" (ipc.ts).

const params = new URLSearchParams(window.location.search);

/** Whether GitPilot runs inside another app. */
export const embedded = params.has("embed");

/** The folder whose repository the app asked to show. */
export const embedRepo = embedded ? params.get("repo") : null;
/** The section to show first, such as "history". */
export const embedSection = embedded ? params.get("section") : null;
/** The app's own theme, which GitPilot follows there. */
export const embedTheme = embedded ? params.get("theme") : null;

if (embedded && window.parent !== window) {
  const host = window.parent as unknown as Record<string, unknown>;
  const own = window as unknown as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(host)) {
    if (key.startsWith("__TAURI")) own[key] = host[key];
  }
}

/**
 * Gives a shortcut GitPilot has no use for to the app it runs in, as if pressed there: keys
 * pressed in a frame don't reach the page around it. Only keys with Ctrl, Alt or Cmd, and F1-F12.
 */
export function passToHost(e: KeyboardEvent): void {
  const frame = window.frameElement;
  const host = frame?.ownerDocument.defaultView;
  if (!frame || !host || e.defaultPrevented) return;
  if (!(e.ctrlKey || e.metaKey || e.altKey || /^F\d+$/.test(e.key))) return;
  const copy = new host.KeyboardEvent("keydown", {
    key: e.key,
    code: e.code,
    ctrlKey: e.ctrlKey,
    shiftKey: e.shiftKey,
    altKey: e.altKey,
    metaKey: e.metaKey,
    repeat: e.repeat,
    bubbles: true,
    cancelable: true,
  });
  if (!frame.dispatchEvent(copy)) e.preventDefault();
}
