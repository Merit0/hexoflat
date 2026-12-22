import type { ProgressState } from '../aggregates/progress-state';
import type { InventoryState } from '../inventory/inventory-state';
import { withoutPortalFrom } from '../portal/portal-state';
import { discardClosedDelveKeys } from './delve-keys';
import { freeDelve, openDelveAt, releasedLevels } from './delve-record';

export interface ReleasedDelve {
  progress: ProgressState;
  inventory: InventoryState;
  removed: string[];
}

export function releaseLostDelve(
  progress: ProgressState,
  inventory: InventoryState,
  lostMapId: string,
): ReleasedDelve {
  const { delves } = progress;
  const record = openDelveAt(delves, lostMapId);
  const { heroId } = progress.knowledge;
  const freed =
    delves && record ? freeDelve(delves, record, { heroId, reason: 'LEVEL_LOST' }) : null;
  const events = freed?.events ?? [];
  const removed = [...new Set([lostMapId, ...releasedLevels(events)])];
  return {
    progress: {
      ...progress,
      ...(freed ? { delves: freed.delves } : {}),
      portal: withoutPortalFrom(progress.portal, removed),
    },
    inventory: discardClosedDelveKeys(inventory, removed, events),
    removed,
  };
}
