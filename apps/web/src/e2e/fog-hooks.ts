import { coordinateKey, getHexNeighbors, hexDistance } from '@hexoflat/engine/utils/hex-utils';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useHeroStore } from '@/stores/hero-store';
import type { TestFogTile, TestHexCoordinates } from './test-api.types';

export const fogTestApi = {
  getPaidSteps: () => useHeroStore().paidSteps,
  findWorldStep(): TestHexCoordinates | null {
    const board = useWorldMapStore().snapshot;
    const hero = useHeroStore().heroCoordinates;
    if (!board || !hero) return null;
    return (
      getHexNeighbors(hero).find((at) => {
        const cell = board.cells.find((entry) => hexDistance(at, entry.coordinates) === 0);
        return (
          cell?.kind === 'revealed' && !cell.mapConnector && board.reach.has(coordinateKey(at))
        );
      }) ?? null
    );
  },
  getFogTiles(center: TestHexCoordinates): TestFogTile[] {
    return (useWorldMapStore().snapshot?.cells ?? []).map((cell) => ({
      coordinates: { ...cell.coordinates },
      distance: hexDistance(center, cell.coordinates),
      revealed: cell.kind === 'revealed',
    }));
  },
  findFogStep(): TestHexCoordinates | null {
    const board = useWorldMapStore().snapshot;
    const hero = useHeroStore().heroCoordinates;
    if (!board || !hero) return null;
    return (
      getHexNeighbors(hero).find((at) => {
        const cell = board.cells.find((entry) => hexDistance(at, entry.coordinates) === 0);
        if (cell?.kind !== 'revealed' || cell.mapConnector || !board.reach.has(coordinateKey(at)))
          return false;
        // Every scenario needs unexplored tiles in both outer rings, so it cannot pass on old fog.
        return [2, 3].every((distance) =>
          board.cells.some(
            (entry) => entry.kind === 'hidden' && hexDistance(at, entry.coordinates) === distance,
          ),
        );
      }) ?? null
    );
  },
};
