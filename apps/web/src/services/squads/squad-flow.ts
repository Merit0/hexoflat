import { announceDelveBossDefeated, announceDelveClosed } from '@/services/delves/delve-messages';
import { holdsMap } from '@/services/world/held-map';
import { watch } from 'vue';
import type { DomainEvent } from '@hexoflat/engine/commands/types';
import { MapRegistry } from '@hexoflat/engine/registry/world-map-registry';
import { i18n } from '@/i18n';
import type { Vector } from '@hexoflat/engine/battle/battlefield-setup';
import { useBattleStore } from '@/stores/battle-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useHeroStore } from '@/stores/hero-store';
import { useGameEventsStore } from '@/stores/game-events-store';
import { logBattleEvents } from '@/services/battle/battle-event-log';
import { bindBattleHandsGate } from '@/services/battle/battle-hands-gate';
import {
  loadServerBattleView,
  sendBattle,
  type BattleReply,
} from '@/services/battle/battle-server';
import { useBattleWarnings } from '@/composables/use-battle-warnings';
import { closeHeroOverlays } from './close-hero-overlays';

const COMPASS = ['E', 'SE', 'SW', 'W', 'NW', 'NE'] as const;

function compassOf(direction: Vector): string {
  const degrees = (Math.atan2(direction.y, direction.x) * 180) / Math.PI;
  const sector = Math.round((((degrees % 360) + 360) % 360) / 60) % 6;
  return COMPASS[sector];
}

function applySquadEvent(event: DomainEvent): string | null {
  const t = i18n.global.t;
  const log = useGameEventsStore();
  const name = useHeroStore().hero.name || 'Hero';
  const payload = event.payload as Record<string, unknown>;
  switch (event.type) {
    case 'SQUAD_REJECTED':
      return t(`squad.rejected.${String(payload.reason)}`);
    case 'SQUAD_SCOUTED':
      log.push(name, t('squad.log.scouted'), 'BATTLE');
      return null;
    case 'AMBUSH':
      log.push(name, t('squad.log.ambush'), 'BATTLE');
      return null;
    default:
      return null;
  }
}

export function applySquadEvents(events: DomainEvent[]): string | null {
  let rejection: string | null = null;
  for (const event of events) rejection = applySquadEvent(event) ?? rejection;
  const world = useWorldMapStore();
  world.markAllTilesDirty();
  return rejection;
}

function furnishDeploy() {
  const world = useWorldMapStore();
  const heroStore = useHeroStore();
  const battleStore = useBattleStore();
  const placement = battleStore.projection?.placement;
  if (!placement || battleStore.deploy) return;
  const heroId = heroStore.hero.id;
  battleStore.furnish(
    {
      biome: placement.biome,
      place: MapRegistry.get(world.currentLocationKey)?.title ?? world.currentLocationKey,
      approach: compassOf(placement.direction),
      ambush: placement.ambush,
      names: { [heroId]: heroStore.hero.name || 'Hero' },
    },
    [heroId],
  );
}

async function settleClosed(reply: BattleReply): Promise<void> {
  const world = useWorldMapStore();
  const battleStore = useBattleStore();
  const closed = reply.events.find((event) => event.type === 'BATTLE_CLOSED');
  const outcome = (closed?.payload as { outcome?: string } | undefined)?.outcome;
  const result = reply.result;
  closeHeroOverlays();
  if (outcome === 'defeat' && result?.travel) {
    await world.respawnHeroAtCamping(result);
    announceDelveClosed(result.events);
    return;
  }
  if (result) {
    world.applyWorldResult(result);
    if (holdsMap(world, result.mapId)) announceDelveBossDefeated(result.events);
  }
  battleStore.close();
}

function bindBattleBridge() {
  useBattleStore().bindBridge({
    request: sendBattle,
    onStep(step) {
      furnishDeploy();
      logBattleEvents(step.events, step.battle);
    },
    closed: settleClosed,
    restore: loadServerBattleView,
  });
}

export function useSquadFlow() {
  const world = useWorldMapStore();
  const battleStore = useBattleStore();

  bindBattleBridge();
  bindBattleHandsGate(useBattleWarnings());

  watch(
    () => battleStore.projection?.outcome,
    (outcome) => {
      if (outcome === 'defeat') closeHeroOverlays();
    },
  );

  watch(
    () => [battleStore.engagement, battleStore.projection, world.map] as const,
    () => {
      furnishDeploy();
      if (battleStore.engagement && !battleStore.projection && world.map) void battleStore.start();
    },
    { immediate: true },
  );
}
