import { computed } from 'vue';
import type { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import type { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { actionWillCost } from '@hexoflat/engine/knowledge/will';
import { willZoneCharges } from '@hexoflat/engine/knowledge/will-zone';
import { i18n } from '@/i18n';
import { useHeroStore } from '@/stores/hero-store';

export function useWillPricing() {
  const heroStore = useHeroStore();
  const will = computed(() => heroStore.knowledge?.current ?? 0);
  const charges = computed(() => willZoneCharges(heroStore.willZoneContext));

  function costOf(tile: HexTileModel | null, actionType: EHexActionType | undefined): number {
    if (!tile || !actionType || !charges.value) return 0;
    return actionWillCost(tile.hexobject, actionType);
  }

  function canAfford(cost: number): boolean {
    return cost <= will.value;
  }

  function shortageText(): string {
    return charges.value && will.value === 0
      ? i18n.global.t('effort.willRequired')
      : i18n.global.t('knowledge.insufficientWill');
  }

  return { costOf, canAfford, shortageText };
}
