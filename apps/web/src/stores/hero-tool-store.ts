import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { defineStore } from 'pinia';
import type { ResolvedAction } from '@hexoflat/engine/game-resolvers/interactions-resolver';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { THeroToolKey } from '@hexoflat/engine/content/equipment.content';

export type ActionMessageIcon = 'will' | 'coins';
export type ActionMessageTone = 'warn' | 'info' | 'success';

interface HeroToolState {
  activeTool: THeroToolKey | null;
  activeItemId: string | null;
  isDragging: boolean;
  hover: IHexCoordinates | null;
  availableActions: ResolvedAction[] | [];
  hintLabel: string | null;
  actionMessage: string | null;
  actionMessageIcon: ActionMessageIcon | null;
  actionMessageTone: ActionMessageTone;
  actionMessageWillCost: number | null;
}

export const useHeroToolStore = defineStore('heroTool', {
  state: (): HeroToolState => ({
    activeTool: HEXOBJECT_KEYS.HAND,
    activeItemId: null,
    isDragging: false,
    hover: null,
    availableActions: [] as ResolvedAction[],
    hintLabel: null as string | null,
    actionMessage: null as string | null,
    actionMessageIcon: null as ActionMessageIcon | null,
    actionMessageTone: 'warn',
    actionMessageWillCost: null as number | null,
  }),

  actions: {
    stopTool() {
      this.activeTool = null;
      this.activeItemId = null;
      this.isDragging = false;
      this.hover = null;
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
  },
});
