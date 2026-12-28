import type { ProgressState } from '../aggregates/progress-state';
import { releaseLostDelve, type ReleasedDelve } from '../delves/release-lost-delve';
import { closeHeroPortal, type BoardById } from '../hero-portal/close-hero-portal';
import type { InventoryState } from '../inventory/inventory-state';

export function recoverLostLevel(
  progress: ProgressState,
  inventory: InventoryState,
  lostMapId: string,
  boardById: BoardById,
): ReleasedDelve {
  const released = releaseLostDelve(progress, inventory, lostMapId);
  const next = structuredClone(released.progress);
  closeHeroPortal(boardById, next, []);
  return { ...released, progress: next };
}
