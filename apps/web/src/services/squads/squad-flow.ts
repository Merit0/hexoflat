import { announceDelveBossDefeated, announceDelveClosed } from '@/services/delves/delve-messages';
import { holdsMap } from '@/services/world/held-map';
import { watch } from 'vue';
import { MapRegistry } from '@hexoflat/engine/registry/world-map-registry';
import { useBattleStore } from '@/stores/battle-store';
import { myEngagement } from '@/stores/world-map-store-helpers';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useHeroStore } from '@/stores/hero-store';
import { logBattleEvents } from '@/services/battle/battle-event-log';
import { bindBattleHandsGate } from '@/services/battle/battle-hands-gate';
import {
  loadServerBattleView,
  sendBattle,
  type BattleReply,
} from '@/services/battle/battle-server';
import { useBattleWarnings } from '@/composables/use-battle-warnings';
import { closeHeroOverlays } from './close-hero-overlays';

function furnishDeploy() {
  const world = useWorldMapStore();
  const heroStore = useHeroStore();
  const battleStore = useBattleStore();
  const placement = battleStore.projection?.placement;
  const engagement = battleStore.engagement;
  if (!placement || !engagement || battleStore.deploy) return;
  const heroId = heroStore.hero.id;
  battleStore.furnish(
    {
      biome: placement.biome,
      place: MapRegistry.get(world.currentLocationKey)?.title ?? world.currentLocationKey,
      ambush: engagement.ambush,
      names: { [heroId]: heroStore.hero.name || 'Hero' },
    },
    [heroId],
  );
}

async function settleClosed(reply: BattleReply): Promise<void> {
  const world = useWorldMapStore();
  const battleStore = useBattleStore();
  const result = reply.result;
  closeHeroOverlays();
  if (result?.travel) {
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
  const world = useWorldMapStore();
  useBattleStore().bindBridge({
    async request(request) {
      const reply = await sendBattle(request);
      const { result } = reply;
      if (!reply.closed && result?.hero && result.reach) {
        const { hero, reach, revealed, engagement } = result;
        world.applyBoardProjection({ hero, reach, revealed, engagement });
      }
      return reply;
    },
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
    () => [battleStore.engagement, battleStore.projection, world.snapshot] as const,
    () => {
      furnishDeploy();
      if (world.snapshot && !battleStore.projection && myEngagement(battleStore.engagement)) {
        void battleStore.start();
      }
    },
    { immediate: true },
  );
}
