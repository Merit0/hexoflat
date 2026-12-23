import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { i18n } from '@/i18n';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { useHeroStore } from '@/stores/hero-store';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { useWorldMapStore } from '@/stores/world-map-store';

export function useWorldCellClick(requestEffort: (target: IHexCoordinates) => Promise<void>) {
  const world = useWorldMapStore();
  const hero = useHeroStore();
  let handlingClick = false;

  return async (target: IHexCoordinates): Promise<void> => {
    const board = world.snapshot;
    if (!board || !world.heroCell) return;
    if (handlingClick || hero.isHeroMoving) {
      useBannerMessageStore().showMessage(i18n.global.t('moveBlocked.moving'));
      return;
    }
    const isExplored = board.cells.some(
      (cell) =>
        cell.kind === 'revealed' && coordinateKey(cell.coordinates) === coordinateKey(target),
    );
    if (!isExplored) return;
    handlingClick = true;
    try {
      await hero.moveHeroTo(target, requestEffort);
    } finally {
      handlingClick = false;
    }
  };
}
