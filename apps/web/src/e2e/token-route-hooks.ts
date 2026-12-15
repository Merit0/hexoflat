import { apiClient } from '@/api/client';
import { inventorySession } from '@/services/inventory/inventory-session';
import { ensurePresence } from '@/services/inventory/inventory-sync';
import { useWorldMapStore } from '@/stores/world-map-store';
import type { TestHexCoordinates, TestHexRouteOptions, TestTokenRoute } from './test-api.types';

interface ServerRoute {
  coordinates: TestHexCoordinates;
  route: TestHexCoordinates[];
}

export async function postWorldFixture<T>(fixture: object): Promise<T> {
  if (import.meta.env.VITE_E2E_HOOKS !== 'true') throw new Error('Test hooks are off');
  const worldStore = useWorldMapStore();
  if (!worldStore.currentMapId) throw new Error('No map');
  await ensurePresence({
    locationKey: worldStore.currentLocationKey,
    mapId: worldStore.currentMapId,
  });
  return apiClient.post<T>('/player/dev/world-fixture', fixture, {
    headers: { 'X-Player-Session': inventorySession.sessionToken ?? '' },
  });
}

export const tokenRouteTestApi = {
  async routeToTokenOnServer(key: string): Promise<TestTokenRoute> {
    const found = await postWorldFixture<ServerRoute>({ kind: 'route-to-token', key });
    return { marker: found.coordinates, route: found.route };
  },
  async routeToHexOnServer(
    to: TestHexCoordinates,
    options: TestHexRouteOptions = {},
  ): Promise<TestHexCoordinates[]> {
    try {
      const found = await postWorldFixture<ServerRoute>({ kind: 'route-to-hex', to, ...options });
      return found.route;
    } catch (error) {
      throw new Error(
        `No server route to (${to.columnIndex}, ${to.rowIndex}): ${(error as Error).message}`,
      );
    }
  },
};
