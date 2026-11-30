import { useHeroStore } from '@/stores/hero-store';
import type { TestHexCoordinates } from './test-api.types';

export const heroMotionTestApi = {
  getHeroCoordinates(): TestHexCoordinates | null {
    const coordinates = useHeroStore().heroCoordinates;
    return coordinates
      ? { columnIndex: coordinates.columnIndex, rowIndex: coordinates.rowIndex }
      : null;
  },
  isHeroMoving(): boolean {
    return useHeroStore().isHeroMoving;
  },
};
