import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import type { TestHexCoordinates } from './test-api.types';

export const heroMotionTestApi = {
  getHeroCoordinates(): TestHexCoordinates | null {
    const coordinates = useWorldMapStore().heroCell;
    return coordinates
      ? { columnIndex: coordinates.columnIndex, rowIndex: coordinates.rowIndex }
      : null;
  },
  isHeroMoving(): boolean {
    return useHeroStore().isHeroMoving;
  },
};
