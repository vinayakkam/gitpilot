import { useSyncExternalStore } from "react";
import type { UndoPoint } from "@/bindings/UndoPoint";

/** An undo the user asked for from a toast, waiting for their confirmation in `UndoDialog`. */
export interface PendingUndo {
  repoId: number;
  point: UndoPoint;
}

let pending: PendingUndo | null = null;
const listeners = new Set<() => void>();

/** Opens (or with `null`, closes) the undo confirmation. */
export function askUndo(next: PendingUndo | null) {
  pending = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePendingUndo(): PendingUndo | null {
  return useSyncExternalStore(subscribe, () => pending);
}
