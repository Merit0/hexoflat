import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { defineStore } from 'pinia';
import type { ResolvedAction } from '@hexoflat/engine/game-resolvers/interactions-resolver';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { THeroToolKey } from '@hexoflat/engine/content/equipment.content';

interface HeroToolState {
  activeTool: THeroToolKey | null;
  activeItemId: string | null;
  isDragging: boolean;
  hover: IHexCoordinates | null;
  availableActions: ResolvedAction[] | [];
  hintLabel: string | null;
}

export const useHeroToolStore = defineStore('heroTool', {
  state: (): HeroToolState => ({
    activeTool: HEXOBJECT_KEYS.HAND,
    activeItemId: null,
    isDragging: false,
    hover: null,
    availableActions: [] as ResolvedAction[],
    hintLabel: null as string | null,
  }),

  actions: {
    stopTool() {
      this.activeTool = null;
      this.activeItemId = null;
      this.isDragging = false;
      this.hover = null;
      this.clearResolvedActions();
    },

    clearResolvedActions() {
      this.availableActions = [];
      this.hintLabel = null;
    },
  },
});
