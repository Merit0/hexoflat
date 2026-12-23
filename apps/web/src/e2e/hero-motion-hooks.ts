import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { hexDistance } from '@hexoflat/engine/utils/hex-utils';
import { fogTestApi } from './fog-hooks';
import type { TestHeroPlace, TestHexCoordinates } from './test-api.types';

export const heroMotionTestApi = {
  getHeroCoordinates(): TestHexCoordinates | null {
    const coordinates = useWorldMapStore().heroCell;
    return coordinates
      ? { columnIndex: coordinates.columnIndex, rowIndex: coordinates.rowIndex }
      : null;
  },
  getHeroPlace(): TestHeroPlace | null {
    const { snapshot, heroCell } = useWorldMapStore();
    if (!snapshot || !heroCell) return null;
    const { locationKey, boardId } = snapshot;
    return { locationKey, boardId, cell: { ...heroCell } };
  },
  findExploringStep(): TestHexCoordinates | null {
    const { snapshot, heroCell } = useWorldMapStore();
    if (!snapshot || !heroCell) return null;
    const hidden = snapshot.cells.filter((cell) => cell.kind === 'hidden');
    const connectors = snapshot.cells.filter(
      (cell) => cell.kind === 'revealed' && cell.mapConnector,
    );
    return (
      fogTestApi
        .getReachableNeighbors({ ...heroCell })
        .filter((at) => !connectors.some((cell) => hexDistance(at, cell.coordinates) === 0))
        .find((at) => hidden.some((cell) => hexDistance(at, cell.coordinates) === 1)) ?? null
    );
  },
  isHeroMoving(): boolean {
    return useHeroStore().isHeroMoving;
  },
};
