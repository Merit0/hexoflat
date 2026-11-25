import { delveProjection } from '@/services/delves/delve-projection';
import { inventorySession } from '@/services/inventory/inventory-session';
import type { TestDelveEntrance } from './test-api.types';

export const delveTestApi = {
  getDelveEntrances(): Record<string, TestDelveEntrance> {
    return { ...delveProjection.value };
  },
  getHeldMapId(): string | null {
    return inventorySession.presence?.mapId ?? null;
  },
};
