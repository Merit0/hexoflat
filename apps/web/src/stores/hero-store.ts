import { CAMP_LOCATION } from '@hexoflat/engine/registry/location-key';
import type { WillZoneContext } from '@hexoflat/engine/knowledge/will-zone';
import type { StartHexActionCommand } from '@hexoflat/engine/commands/hex-engine-commands';
import { knowledgePanelMode } from '@/composables/use-knowledge-panel';
import type { KnowledgeState } from '@hexoflat/engine/knowledge/state';
import type { KnowledgeAction } from '@hexoflat/engine/knowledge/commands';
import {
  dispatchHexAction,
  dispatchDevWillGrant,
  dispatchKnowledge,
  dispatchSkillSacrifice,
  dispatchSkillsReset,
  isAtKnowledgeBook,
  locationWillZone,
} from '@/services/knowledge/knowledge-controller';
import { defineStore } from 'pinia';
import { SHIELD_SLOTS } from '@/constants/shield-slots';
import type { SacrificeOptionId } from '@hexoflat/engine/skills/sacrifice-rules';
import type { SkillId } from '@hexoflat/engine/skills/skill-content';
import { getSkillBonuses } from '@hexoflat/engine/skills/skill-rules';
import { i18n } from '@/i18n';
import { assertNever } from '@hexoflat/engine/utils/assert-never';
import type { WorldWalk } from '@hexoflat/engine/world/server-world';
import {
  HERO_BASE_HEALTH,
  HeroModel,
  type HeroHealthState,
} from '@hexoflat/engine/models/hero-model';
import { fetchHero } from '../api/Requests';
import { ApiError } from '../api/client';
import { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import type { HeroState } from '@hexoflat/engine/hero-movement/hero-state';
import type { PortalLink } from '@hexoflat/engine/portal/portal-state';
import { portalLocation } from '@/services/world/portal-service';
import { portalFxBusy } from '@/render/portal-fx';
import { announceConfirmedStep, showStepRefusal } from '@/services/hero-movement/land-step';
import { writeBlob } from '@/services/persistence/world-blob-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { closeBoardsForWalk } from '@/services/hero-movement/close-boards-for-walk';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import {
  bindHealthListener,
  bindKillsListener,
  bindPaidStepsListener,
  bindPlayerReach,
  bindStepsListener,
  bindKnowledgeListener,
  bindPortalListener,
  endPlayerSession,
  startPlayerSession,
} from '@/services/inventory/inventory-sync';
import { loadServerBattleView } from '@/services/battle/battle-server';
import { inventorySession } from '@/services/inventory/inventory-session';
import type { WorldCommandResult } from '@/services/inventory/inventory-sync';
import { buildClientHint } from '@/services/world/served-world';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { useGameEventsStore } from '@/stores/game-events-store';
import { useBattleStore } from '@/stores/battle-store';
import { useWorldMapStore } from '@/stores/world-map-store';

type HeroNavState = {
  locationKey: LocationKey;
  locationMapId: string | null;
  returnStack: Array<{ locationKey: string; mapId: string }>;
};

function defaultNav(): HeroNavState {
  return {
    locationKey: CAMP_LOCATION,
    locationMapId: null,
    returnStack: [],
  };
}

const HERO_NAV_KEY = 'nav';

export const useHeroStore = defineStore('hero', {
  state: () => ({
    hero: new HeroModel(),
    progressReady: false,
    knowledge: null as KnowledgeState | null,
    paidSteps: 0,
    knowledgeError: false,
    nav: defaultNav(),
    isHeroMoving: false,
    extraShields: 0,
    portal: null as PortalLink | null,
  }),

  getters: {
    heroCoordinates: (): Readonly<IHexCoordinates> | null =>
      useWorldMapStore().snapshot?.heroCoordinates ?? null,
    coins: () => useHeroInventoryStore().countItem(HEXOBJECT_KEYS.COINS),
    isAlive: (s) => s.hero.getHealth() > 0,
    heroHp: (s) => s.hero.currentHealth,
    heroHpMax: (s) => s.hero.getEffectiveMaxHealth(),
    skillBonuses: (s) => getSkillBonuses(s.knowledge?.skills ?? {}),
    willZoneContext(): WillZoneContext {
      return {
        willZone: locationWillZone(useWorldMapStore().currentLocationKey),
        combatActive: useBattleStore().inBattle,
      };
    },
  },

  actions: {
    loadKnowledge() {
      bindPlayerReach((update) => useWorldMapStore().applyBoardProjection(update));
      bindKnowledgeListener((knowledge) => {
        if (knowledge && knowledge.heroId === this.hero.id) this.knowledge = knowledge;
      });
      bindPortalListener((portal) => {
        this.portal = portal;
      });
      bindHealthListener((health) => {
        this.applyHealth(health);
      });
      bindKillsListener((kills) => {
        this.hero.setKills(kills);
      });
      bindStepsListener((steps) => {
        this.hero.setSteps(steps);
      });
      bindPaidStepsListener((paidSteps) => {
        this.paidSteps = paidSteps;
      });
      this.paidSteps = inventorySession.paidSteps;
      if (inventorySession.health) this.applyHealth(inventorySession.health);
      this.hero.setKills(inventorySession.kills);
      this.hero.setSteps(inventorySession.steps);
      this.portal = inventorySession.portal;
      this.knowledge = inventorySession.knowledge;
      this.knowledgeError = !this.knowledge;
    },

    applyHealth(health: HeroHealthState) {
      this.hero.setMaxHealth(HERO_BASE_HEALTH).restoreHealth(health);
      this.progressReady = true;
    },

    knowledgeHost(world: ReturnType<typeof useWorldMapStore>) {
      const heroId = this.hero.id;
      const mapId = world.currentMapId;
      const combatActive = useBattleStore().inBattle;
      return {
        heroId,
        map: world.map as HexMapModel,
        context: {
          locationKey: world.currentLocationKey,
          willZone: locationWillZone(world.currentLocationKey),
          mapId: world.currentMapId ?? '',
          combatActive,
          moving: this.isHeroMoving,
          coordinates: this.heroCoordinates ?? undefined,
          atBook: isAtKnowledgeBook(world.map as HexMapModel, this.heroCoordinates),
        },
        engineContext: world.buildEngineContext(),
        clientHint: () => buildClientHint(useHeroToolStore()),
        applyWorldResult: (result: WorldCommandResult) => world.applyWorldResult(result),
        travelTo: (locationKey: LocationKey) => world.goToLocation(locationKey),
        hero: this.engineHeroState(this.heroCoordinates ?? { columnIndex: 0, rowIndex: 0 }),
        location: portalLocation(world.currentLocationKey, world.currentMapId),
        isCurrent: () =>
          this.hero.id === heroId &&
          world.currentMapId === mapId &&
          useBattleStore().inBattle === combatActive,
      };
    },

    async knowledgeAction(action: KnowledgeAction): Promise<boolean> {
      const world = useWorldMapStore();
      if (!world.map || !this.knowledge || this.knowledgeError) return false;
      const heroId = this.hero.id;
      try {
        const result = await dispatchKnowledge(
          { ...this.knowledgeHost(world), state: this.knowledge },
          action,
        );
        if (heroId !== this.hero.id) return false;
        this.knowledge = result.state;
        return result.accepted;
      } catch {
        this.knowledgeError = true;
        return false;
      }
    },

    devAddShield(): void {
      if (!import.meta.env.DEV) return;
      this.extraShields = Math.min(SHIELD_SLOTS, this.extraShields + 1);
    },

    async devGrantWill(amount: number): Promise<void> {
      if (!import.meta.env.DEV || !this.knowledge) return;
      const heroId = this.hero.id;
      const state = await dispatchDevWillGrant(amount);
      if (heroId === this.hero.id && state) this.knowledge = state;
    },

    async sacrificeToSkill(skillId: SkillId, option: SacrificeOptionId): Promise<boolean> {
      const world = useWorldMapStore();
      if (!world.map || !this.knowledge || this.knowledgeError) return false;
      const heroId = this.hero.id;
      try {
        const result = await dispatchSkillSacrifice(
          { ...this.knowledgeHost(world), state: this.knowledge },
          skillId,
          option,
        );
        if (heroId !== this.hero.id) return false;
        this.knowledge = result.state;
        return result.accepted;
      } catch {
        this.knowledgeError = true;
        return false;
      }
    },

    async resetSkills(): Promise<boolean> {
      const world = useWorldMapStore();
      if (!world.map || !this.knowledge || this.knowledgeError) return false;
      const heroId = this.hero.id;
      try {
        const result = await dispatchSkillsReset({
          ...this.knowledgeHost(world),
          state: this.knowledge,
        });
        if (heroId !== this.hero.id) return false;
        this.knowledge = result.state;
        return result.accepted;
      } catch {
        this.knowledgeError = true;
        return false;
      }
    },

    async startHexAction(command: StartHexActionCommand) {
      const world = useWorldMapStore();
      if (!world.map || this.knowledgeError) return null;
      const heroId = this.hero.id;
      try {
        const battleStore = useBattleStore();
        const held = {
          battle: undefined,
          engagement: battleStore.engagement ?? undefined,
        };
        const result = await dispatchHexAction(this.knowledgeHost(world), command, held);
        if (result.held.engagement !== held.engagement) {
          battleStore.engage(result.held.engagement ?? null);
        }
        if (heroId === this.hero.id) {
          this.knowledge = result.state;
        }
        return result.events;
      } catch {
        this.knowledgeError = true;
        return null;
      }
    },

    saveNavToStorage() {
      writeBlob(HERO_NAV_KEY, JSON.stringify(this.nav));
    },

    setLocation(locationKey: LocationKey, mapId: string) {
      this.nav.locationKey = locationKey;
      this.nav.locationMapId = mapId;
      this.saveNavToStorage();
    },

    setPendingLocation(locationKey: LocationKey) {
      this.nav.locationKey = locationKey;
      this.nav.locationMapId = null;
      this.saveNavToStorage();
    },

    async getHero(): Promise<boolean> {
      try {
        const hero = await fetchHero();

        this.hero.id = hero.id;
        this.hero.origin = hero.origin;
        this.hero.setName(hero.name);
        await startPlayerSession(hero.id);
        await loadServerBattleView();
        this.loadKnowledge();

        return true;
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          console.warn('Hero is not retrieved by API');
        } else {
          console.error('Failed to fetch hero:', error);
        }
        return false;
      }
    },

    healHero(health: number): void {
      this.hero.setHealth((this.hero.currentHealth ?? 0) + health);
      this.hero.adjustHealthOnStatChange();
    },

    resetHero(): void {
      console.log('Resetting hero state');
      this.hero = new HeroModel();
      this.progressReady = false;
      this.knowledge = null;
      this.paidSteps = 0;
      this.knowledgeError = false;
      this.extraShields = 0;
      this.portal = null;
      this.nav = defaultNav();
      bindKnowledgeListener(null);
      bindPlayerReach(null);
      bindPortalListener(null);
      bindHealthListener(null);
      bindKillsListener(null);
      bindPaidStepsListener(null);
      bindStepsListener(null);
      endPlayerSession();
      useHeroInventoryStore().reset();
      useHeroStashStore().reset();
    },

    engineHeroState(coordinates: IHexCoordinates): HeroState {
      return {
        id: this.hero.id,
        controlledBy: null,
        coordinates: { ...coordinates },
        heroSteps: this.hero.heroSteps ?? 0,
        portal: this.portal,
      };
    },

    engageAmbush(engagement: ClientEngagement) {
      useBattleStore().engage(engagement);
      useGameEventsStore().push(this.hero.name ?? 'Hero', i18n.global.t('squad.spotted'), 'BATTLE');
    },

    announceWalkStop(walk: WorldWalk | undefined): IHexCoordinates | undefined {
      if (!walk) return undefined;
      switch (walk.stopReason) {
        case 'STEP_REFUSED':
          showStepRefusal(walk.code);
          return walk.code === 'INSUFFICIENT_WILL' ? walk.at : undefined;
        case 'TRAVEL_REFUSED':
          showStepRefusal(walk.code);
          return undefined;
        case 'TARGET_REACHED':
        case 'MAP_CONNECTOR':
        case 'AMBUSH':
          return undefined;
        default:
          return assertNever(walk);
      }
    },

    async moveHeroTo(
      target: IHexCoordinates,
      requestEffort?: (target: IHexCoordinates) => Promise<void>,
    ): Promise<boolean> {
      const world = useWorldMapStore();
      const tool = useHeroToolStore();
      if (!world.snapshot?.heroCoordinates || portalFxBusy.value) return false;
      if (knowledgePanelMode.value === 'hall') {
        tool.setActionMessage(i18n.global.t('moveBlocked.panel'));
        return false;
      }
      if (this.isHeroMoving) {
        tool.setActionMessage(i18n.global.t('moveBlocked.moving'));
        return false;
      }
      closeBoardsForWalk();
      if (tool.isDragging) return false;
      if (tool.isLocked) tool.cancelLockedAction('MOVE');

      this.isHeroMoving = true;
      try {
        const { columnIndex, rowIndex } = target;
        const position = { columnIndex, rowIndex };
        const outcome = await world.stepOnServer(position);
        if (outcome.kind !== 'applied') {
          showStepRefusal(outcome.code);
          if (outcome.kind === 'refused' && outcome.code === 'INSUFFICIENT_WILL') {
            await requestEffort?.(outcome.at);
          }
          return false;
        }
        const effortTarget = this.announceWalkStop(outcome.walk);
        if (effortTarget) await requestEffort?.(effortTarget);
        if (!outcome.moved) return false;
        announceConfirmedStep(this, outcome.ambush);
        return true;
      } finally {
        this.isHeroMoving = false;
      }
    },
  },
});
