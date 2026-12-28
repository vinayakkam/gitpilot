import type { AppError } from "@/bindings/AppError";
import type { RecentError } from "@/bindings/RecentError";

/** How many errors are remembered for Copy diagnostics. Kept in memory only, never on disk. */
export const KEEP = 20;

let recent: RecentError[] = [];

/** Remembers an error the app showed, for Copy diagnostics. The backend removes secrets. */
export function recordError(title: string, error?: AppError | null, body?: string): void {
  recent = [
    ...recent.slice(-(KEEP - 1)),
    { at: Date.now(), title, kind: error?.kind ?? null, message: error?.message ?? body ?? null, detail: error?.detail ?? null },
  ];
}

export function recentErrors(): RecentError[] {
  return recent;
}

/** For tests. */
export function clearRecentErrors(): void {
  recent = [];
}
