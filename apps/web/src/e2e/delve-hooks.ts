import { isDelveLocation } from '@hexoflat/engine/registry/location-key';
import { isTraversableTile } from '@hexoflat/engine/hero-movement/movement-grid';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { squadsSeeing } from '@hexoflat/engine/squads/squad-state';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { delveProjection } from '@/services/delves/delve-projection';
import { inventorySession } from '@/services/inventory/inventory-session';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import type { TestDelveEntrance, TestHexCoordinates } from './test-api.types';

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
  findDelveStep(): TestHexCoordinates | null {
    const world = useWorldMapStore();
    const map = world.map as HexMapModel | null;
    const from = useHeroStore().heroCoordinates;
    if (!map || !from || !isDelveLocation(world.currentLocationKey)) return null;

    const walkable = getHexNeighbors(from).filter((at) => {
      const tile = world.getTileAt(at);
      return tile && !tile.exit && !tile.hexobject && isTraversableTile(tile);
    });
    const safe = walkable.find((at) => squadsSeeing(map, at).length === 0);
    return safe ?? walkable[0] ?? null;
  },
};
