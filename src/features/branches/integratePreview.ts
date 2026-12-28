import type { IntegratePreview } from "@/bindings/IntegratePreview";

/** Git would refuse, or there is nothing to do: the confirm button stays off. */
export function previewBlocks(p: IntegratePreview | null): boolean {
  return !!p && (p.upToDate || p.unrelated || p.ffOnlyRefused || p.blockedBy.length > 0);
}
