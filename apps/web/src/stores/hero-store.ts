import { travelStepBudget } from '@hexoflat/engine/knowledge/math';
import { CAMP_LOCATION } from '@hexoflat/engine/registry/location-key';
import { worldStepContext } from '@/services/hero-movement/world-step-context';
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
import { applyCommand, type HexEngineState } from '@hexoflat/engine';
import type { Engagement } from '@hexoflat/engine/squads/engagement';
import { isEnterableTile } from '@hexoflat/engine/hero-movement/move-planner';
import type { HeroState } from '@hexoflat/engine/hero-movement/hero-state';
import type { PortalLink } from '@hexoflat/engine/portal/portal-state';
import { portalLocation } from '@/services/world/portal-service';
import { portalFxBusy } from '@/render/portal-fx';
import { isBlockedStep, landStep, logWalk } from '@/services/hero-movement/land-step';
import { walkNeedsWill, walkShortageText } from '@/services/hero-movement/will-shortage';
import { executeMovementRoute } from '@/services/hero-movement/movement-executor';
import { writeBlob } from '@/services/persistence/world-blob-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { closeBoardsForWalk } from '@/services/hero-movement/close-boards-for-walk';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import {
  bindHealthListener,
  bindKillsListener,
  bindPaidStepsListener,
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
import { isRecoveredRefusal } from '@/services/world/held-map';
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
    heroCoordinates: null as IHexCoordinates | null,
    isHeroMoving: false,
    extraShields: 0,
    portal: null as PortalLink | null,
  }),

  getters: {
    coins: () => useHeroInventoryStore().countItem(HEXOBJECT_KEYS.COINS),
    isAlive: (s) => s.hero.getHealth() > 0,
    heroHp: (s) => s.hero.currentHealth,
    heroHpMax: (s) => s.hero.getEffectiveMaxHealth(),
    skillBonuses: (s) => getSkillBonuses(s.knowledge?.skills ?? {}),
    worldStepContext: (s) => worldStepContext(s.paidSteps),
    willZoneContext(): WillZoneContext {
      return {
        willZone: locationWillZone(useWorldMapStore().currentLocationKey),
        combatActive: useBattleStore().inBattle,
      };
    },
  },

  actions: {
    loadKnowledge() {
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
      bindPortalListener(null);
      bindHealthListener(null);
      bindKillsListener(null);
      bindPaidStepsListener(null);
      bindStepsListener(null);
      endPlayerSession();
      useHeroInventoryStore().reset();
      useHeroStashStore().reset();
    },

    /**
     * Free-roam movement goes through the engine's MOVE_HERO command, so the
     * route comes back as a domain event rather than being computed here.
     * Returns the route without the hero's current tile.
     */
    engineHeroState(coordinates: IHexCoordinates): HeroState {
      return {
        id: this.hero.id,
        controlledBy: null,
        coordinates: { ...coordinates },
        heroSteps: this.hero.heroSteps ?? 0,
        portal: this.portal,
      };
    },

    planFreeRoamRoute(
      map: HexMapModel,
      target: IHexCoordinates,
    ): { route: IHexCoordinates[] | null; affordable: boolean; ambush: Engagement | null } {
      const worldStore = useWorldMapStore();
      const battleStore = useBattleStore();
      const heroState = this.engineHeroState(this.heroCoordinates!);
      const planned: HexEngineState = {
        map,
        heroes: { [heroState.id]: heroState },
        engagement: battleStore.engagement ?? undefined,
      };

      const { events } = applyCommand(
        planned,
        { type: 'MOVE_HERO', payload: { heroId: heroState.id, target } },
        worldStore.buildEngineContext(),
      );

      const moved = events.find((e) => e.type === 'HERO_MOVED') as
        { type: 'HERO_MOVED'; payload: { heroId: string; path: IHexCoordinates[] } } | undefined;

      const route = moved?.payload.path.slice(1) ?? null;
      const budget = travelStepBudget(
        route?.length ?? 0,
        this.knowledge?.current ?? 0,
        this.willZoneContext,
        this.worldStepContext,
      );
      const affordable = !route || route.length <= budget;
      const ambush = events.some((e) => e.type === 'AMBUSH') ? (planned.engagement ?? null) : null;
      return { route: affordable ? route : null, affordable, ambush };
    },

    engageAmbush(engagement: Engagement) {
      useBattleStore().engage(engagement);
      useGameEventsStore().push(this.hero.name ?? 'Hero', i18n.global.t('squad.spotted'), 'BATTLE');
    },

    async moveHeroTo(target: IHexCoordinates): Promise<boolean> {
      const worldStore = useWorldMapStore();
      const heroToolStore = useHeroToolStore();
      const battleStore = useBattleStore();

      if (!worldStore.map || !this.heroCoordinates) return false;
      const warn = (message: string, icon: 'will' | null = null) => {
        heroToolStore.setActionMessage(message, icon);
        return false;
      };
      if (knowledgePanelMode.value === 'hall') return warn(i18n.global.t('moveBlocked.panel'));
      if (portalFxBusy.value) return false;
      closeBoardsForWalk();
      if (heroToolStore.isDragging) return false;
      if (this.isHeroMoving) return warn(i18n.global.t('moveBlocked.moving'));
      if (battleStore.inBattle) return warn(i18n.global.t('moveBlocked.inBattle'));

      const map = worldStore.map as HexMapModel;
      if (!isEnterableTile(map, target)) return warn(i18n.global.t('moveBlocked.blockedTile'));

      const plan = this.planFreeRoamRoute(map, target);
      const route = plan.route;
      const will = { current: this.knowledge?.current ?? 0, zone: this.willZoneContext };
      if (!plan.affordable || (!route && walkNeedsWill(map, this.heroCoordinates, target, will)))
        return warn(walkShortageText(will.current), 'will');
      if (!route) return warn(i18n.global.t('moveBlocked.tooFar'));

      let stepsTaken = 0;
      const ambushAt = plan.ambush ? route[route.length - 1] : null;

      if (heroToolStore.isLocked) {
        heroToolStore.cancelLockedAction('MOVE');
      }

      this.isHeroMoving = true;

      try {
        await executeMovementRoute(route, async (coord) => {
          const stepped = await worldStore.stepOnServer(coord);
          if (isRecoveredRefusal(stepped.code)) return false;
          if (!stepped.ok) {
            const blocked = isBlockedStep(stepped.code);
            heroToolStore.setActionMessage(
              blocked
                ? i18n.global.t('moveBlocked.blockedTile')
                : walkShortageText(this.knowledge?.current ?? 0),
              blocked ? null : 'will',
            );
            return false;
          }
          stepsTaken += 1;
          const spotted =
            !!stepped.ambush ||
            (!!plan.ambush &&
              coord.columnIndex === ambushAt?.columnIndex &&
              coord.rowIndex === ambushAt.rowIndex);
          landStep(this, worldStore, coord, spotted ? (stepped.ambush ?? plan.ambush) : null);
          if (spotted) return false;
        });
      } finally {
        this.isHeroMoving = false;
      }

      logWalk(this, stepsTaken);

      return stepsTaken > 0;
    },
  },
});
