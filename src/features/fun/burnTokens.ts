/**
 * Token burner mode lives in Files, as its Live tab. Anything can ask for it -- the palette, the
 * button in Settings -- and Files picks the request up when it mounts or, if it is already open,
 * from the event.
 */
export const TOKEN_BURNER_EVENT = "gitpilot:token-burner";

let pending = false;

/** Go to Files and open its Live tab. `go` is the store's `setSection`. */
export function burnTokens(go: (section: "files") => void) {
  pending = true;
  go("files");
  window.dispatchEvent(new CustomEvent(TOKEN_BURNER_EVENT));
}

/** Whether someone asked for the Live tab since Files last looked; asking clears it. */
export function takeBurnRequest(): boolean {
  const was = pending;
  pending = false;
  return was;
}
