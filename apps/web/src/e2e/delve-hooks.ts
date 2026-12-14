import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { apiClient } from '@/api/client';
import { applyProgress, settleInventorySync } from '@/services/inventory/inventory-sync';
import { delveProjection } from '@/services/delves/delve-projection';
import { inventorySession } from '@/services/inventory/inventory-session';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import type { TestDelveEntrance, TestHexCoordinates, TestServerToken } from './test-api.types';
import { postWorldFixture } from './token-route-hooks';

export const delveTestApi = {
  getDelveEntrances(): Record<string, TestDelveEntrance> {
    return { ...delveProjection.value };
  },
  getHeldMapId(): string | null {
    return inventorySession.presence?.mapId ?? null;
  },
  getSecretPathChoices() {
    const from = useHeroStore().heroCoordinates;
    const world = useWorldMapStore();
    if (!from) return [];
    return getHexNeighbors(from).flatMap((at) => {
      const tile = world.getTileAt(at);
      return tile?.isRevealed && tile.secretPathNumber ? [{ at, ...tile.secretPathNumber }] : [];
    });
  },
  async findDelveStepOnServer(): Promise<TestHexCoordinates> {
    const found = await postWorldFixture<{ coordinates: TestHexCoordinates }>({
      kind: 'delve-step',
    });
    return found.coordinates;
  },
  async findSafeDelveStepOnServer(to: TestHexCoordinates): Promise<TestHexCoordinates | null> {
    const found = await postWorldFixture<{ route: TestHexCoordinates[] }>({
      kind: 'delve-step',
      to,
    });
    return found.route[0] ?? null;
  },
  async solveDelveEntryPuzzle(): Promise<void> {
    if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
    const solved = await postWorldFixture<{
      aggregates?: { progress: Parameters<typeof applyProgress>[0] };
    }>({ kind: 'solve-entry-puzzle' });
    if (solved.aggregates) applyProgress(solved.aggregates.progress);
    const world = useWorldMapStore();
    await world.reloadLocationMap(world.currentLocationKey);
  },
  async pinDelveSeed(seed: string): Promise<void> {
    if (import.meta.env.VITE_E2E_HOOKS !== 'true') return;
    await settleInventorySync();
    const answer = await apiClient.post<{
      aggregates: { progress: Parameters<typeof applyProgress>[0] };
    }>(
      '/player/dev/delve-seed-fixture',
      { seed },
      { headers: { 'X-Player-Session': inventorySession.sessionToken ?? '' } },
    );
    applyProgress(answer.aggregates.progress);
  },
  async findTilesWithKeyOnServer(key: string): Promise<TestServerToken[]> {
    const result = await postWorldFixture<{ found: TestServerToken[] }>({
      kind: 'find-tokens',
      key,
    });
    return result.found;
  },
};
