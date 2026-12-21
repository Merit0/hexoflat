import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { defineStore } from 'pinia';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import type { ResolvedAction } from '@hexoflat/engine/game-resolvers/interactions-resolver';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { THeroToolKey } from '@hexoflat/engine/content/equipment.content';

export type ActionMessageIcon = 'will' | 'coins';
export type ActionMessageTone = 'warn' | 'info' | 'success';

interface HeroToolState {
  activeTool: THeroToolKey | null;
  activeItemId: string | null;
  isDragging: boolean;
  heroHex: IHexCoordinates | null;
  hover: IHexCoordinates | null;
  availableActions: ResolvedAction[] | [];
  hintLabel: string | null;
  actionMessage: string | null;
  actionMessageIcon: ActionMessageIcon | null;
  actionMessageTone: ActionMessageTone;
  actionMessageWillCost: number | null;
  holds: number;

  treesCut: number;
  stoneCollected: number;
}

export const useHeroToolStore = defineStore('heroTool', {
  state: (): HeroToolState & { allowedKeys: string[] } => ({
    activeTool: HEXOBJECT_KEYS.HAND,
    activeItemId: null,
    isDragging: false,
    heroHex: null,
    hover: null,
    allowedKeys: [],
    availableActions: [] as ResolvedAction[],
    hintLabel: null as string | null,
    actionMessage: null as string | null,
    actionMessageIcon: null as ActionMessageIcon | null,
    actionMessageTone: 'warn',
    actionMessageWillCost: null as number | null,
    holds: 0,

    treesCut: 0,
    stoneCollected: 0,
  }),

  getters: {
    isBusy: (s) => s.holds > 0,
    allowedKeySet: (s) => new Set(s.allowedKeys),
  },

  actions: {
    useTool(
      tool: THeroToolKey,
      heroCoords: IHexCoordinates,
      preferredHover?: IHexCoordinates | null,
      itemId: string | null = null,
    ) {
      this.activeTool = tool;
      this.activeItemId = itemId;
      this.isDragging = true;
      this.heroHex = { ...heroCoords };
      this.hover = null;

      const neighbors = getHexNeighbors(heroCoords);
      this.allowedKeys = neighbors.map((c) => coordinateKey(c));

      if (preferredHover) {
        const preferredKey = coordinateKey(preferredHover);
        const directNeighbor = neighbors.find((c) => coordinateKey(c) === preferredKey);
        if (directNeighbor) {
          this.hover = directNeighbor;
          return;
        }
      }

      this.hover = neighbors.length ? neighbors[0] : null;
    },

    holdTool() {
      this.holds += 1;
    },

    releaseTool() {
      this.holds = Math.max(0, this.holds - 1);
    },

    updateHover(coords: IHexCoordinates) {
      if (!this.isDragging || !this.heroHex) return;

      const key = coordinateKey(coords);
      if (!this.allowedKeySet.has(key)) return;

      this.hover = coords;
    },

    stopTool() {
      this.activeTool = null;
      this.activeItemId = null;
      this.isDragging = false;
      this.heroHex = null;
      this.hover = null;
      this.allowedKeys = [];
      this.clearResolvedActions();
    },

    setActionMessage(
      message: string,
      icon: ActionMessageIcon | null = null,
      willCost: number | null = null,
      tone: ActionMessageTone = 'warn',
    ) {
      this.actionMessage = message;
      this.actionMessageIcon = icon;
      this.actionMessageWillCost = willCost;
      this.actionMessageTone = tone;
    },

    clearActionMessage() {
      this.actionMessage = null;
      this.actionMessageIcon = null;
      this.actionMessageWillCost = null;
      this.actionMessageTone = 'warn';
    },

    clearResolvedActions() {
      this.availableActions = [];
      this.hintLabel = null;
    },

    addTreeCut(amount = 1) {
      this.treesCut += amount;
    },

    collectStones(amount = 1) {
      this.stoneCollected += amount;
    },
  },
});
