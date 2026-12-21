import { coordinateKey, getHexNeighbors, hexDistance } from '@hexoflat/engine/utils/hex-utils';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useHeroStore } from '@/stores/hero-store';
import type { BoardSnapshot } from '@/services/world/board-snapshot';
import type { TestFogTile, TestHexCoordinates } from './test-api.types';

function reachableNeighbors(board: BoardSnapshot, from: TestHexCoordinates): TestHexCoordinates[] {
  return getHexNeighbors(from).filter((at) => board.reach.has(coordinateKey(at)));
}

export const fogTestApi = {
  getPaidSteps: () => useHeroStore().paidSteps,
  getReachableNeighbors(from: TestHexCoordinates): TestHexCoordinates[] {
    const board = useWorldMapStore().snapshot;
    return board ? reachableNeighbors(board, from) : [];
  },
  findWorldStep(): TestHexCoordinates | null {
    const board = useWorldMapStore().snapshot;
    const hero = useHeroStore().heroCoordinates;
    if (!board || !hero) return null;
    return (
      reachableNeighbors(board, hero).find((at) => {
        const cell = board.cells.find((entry) => hexDistance(at, entry.coordinates) === 0);
        return cell?.kind === 'revealed' && !cell.mapConnector;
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
      reachableNeighbors(board, hero).find((at) => {
        const cell = board.cells.find((entry) => hexDistance(at, entry.coordinates) === 0);
        if (cell?.kind !== 'revealed' || cell.mapConnector) return false;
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
