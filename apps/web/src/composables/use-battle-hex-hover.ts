import { shallowRef } from 'vue';
import type { HexHoverAnchor } from '@/composables/use-hex-hover-info';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';

export interface BattleHexHoverTarget {
  hex: IHexCoordinates;
  anchor: HexHoverAnchor;
}

const battleHexHoverTarget = shallowRef<BattleHexHoverTarget | null>(null);

export function useBattleHexHover() {
  function point(hex: IHexCoordinates | null, anchor: HexHoverAnchor | null) {
    battleHexHoverTarget.value = hex && anchor ? { hex, anchor } : null;
  }

  return { target: battleHexHoverTarget, point };
}
