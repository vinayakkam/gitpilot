import "@testing-library/jest-dom/vitest";
import { configure } from "@testing-library/react";

// Slow machines (CI runners, a busy laptop) need longer than the 1 s default to find elements.
configure({ asyncUtilTimeout: 4000 });

// jsdom has no ResizeObserver, and the diff viewer measures itself with one. A stub that
// never fires is enough: the viewer falls back to the width jsdom reports (0).
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
