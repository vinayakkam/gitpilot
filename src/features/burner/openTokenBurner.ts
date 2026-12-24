/**
 * The bar comes with token burner mode, but floats over every page, so it is mounted once
 * in the app shell and opened by this event from wherever the button is.
 */
export const ASK_EVENT = "gitpilot:token-burner-ask";

export function openTokenBurner() {
  window.dispatchEvent(new CustomEvent(ASK_EVENT));
}
