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
    const hero = useWorldMapStore().heroCell;
    if (!board || !hero) return null;
    return (
      reachableNeighbors(board, hero).find((at) => {
        const cell = board.cells.find((entry) => hexDistance(at, entry.coordinates) === 0);
        return cell?.kind === 'revealed' && !cell.mapConnector;
      }) ?? null
    );
  },
  getFogTiles(): TestFogTile[] {
    return (useWorldMapStore().snapshot?.cells ?? []).map((cell) => ({
      coordinates: { ...cell.coordinates },
      revealed: cell.kind === 'revealed',
    }));
  },
};
