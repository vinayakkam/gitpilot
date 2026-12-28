import { beforeEach, expect, test } from "vitest";
import { KEEP, clearRecentErrors, recentErrors, recordError } from "./recentErrors";

beforeEach(clearRecentErrors);

test("keeps the last errors with their kind, message and detail", () => {
  recordError("Push failed", { kind: "authFailed", message: "Sign-in refused.", detail: "fatal: x" });
  recordError("Something else", null, "Plain body");
  const [a, b] = recentErrors();
  expect(a).toMatchObject({ title: "Push failed", kind: "authFailed", message: "Sign-in refused.", detail: "fatal: x" });
  expect(b).toMatchObject({ title: "Something else", kind: null, message: "Plain body", detail: null });
});

test("forgets the oldest past the limit", () => {
  for (let i = 0; i < KEEP + 5; i++) recordError(`E${i}`);
  expect(recentErrors()).toHaveLength(KEEP);
  expect(recentErrors()[0]?.title).toBe("E5");
});
