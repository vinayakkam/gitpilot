/** A press or key from the person at the computer, not one the pilot made. Browsers mark them, and pages can't fake it. */
export const byHand = (e: Event) => e.isTrusted;
