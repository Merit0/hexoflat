import { apiClient } from '@/api/client';
import { inventorySession } from '@/services/inventory/inventory-session';
import { ensurePresence } from '@/services/inventory/inventory-sync';
import { useWorldMapStore } from '@/stores/world-map-store';
import type { TestHexCoordinates, TestTokenRoute } from './test-api.types';

export const tokenRouteTestApi = {
  async routeToTokenOnServer(key: string): Promise<TestTokenRoute> {
    if (import.meta.env.VITE_E2E_HOOKS !== 'true') throw new Error('Test hooks are off');
    const worldStore = useWorldMapStore();
    if (!worldStore.currentMapId) throw new Error('No map');
    await ensurePresence({
      locationKey: worldStore.currentLocationKey,
      mapId: worldStore.currentMapId,
    });
    const found = await apiClient.post<{
      coordinates: TestHexCoordinates;
      route: TestHexCoordinates[];
    }>(
      '/player/dev/world-fixture',
      { kind: 'route-to-token', key },
      { headers: { 'X-Player-Session': inventorySession.sessionToken ?? '' } },
    );
    return { marker: found.coordinates, route: found.route };
  },
};
