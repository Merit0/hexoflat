import { sendWorldCommand } from '@/services/inventory/inventory-sync';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  battleWith,
  hero as battleHero,
  skeleton,
} from '@hexoflat/engine/battle/battle-test-setup';
import { projectBattleForViewer } from '@hexoflat/engine/battle/projection';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { i18n } from '@/i18n';
import { applyDelveProjection } from '@/services/delves/delve-projection';
import { reachTreeOf } from '@/services/world/board-snapshot';
import { refusedWorldCommand } from '@/services/inventory/world-command-result';
import * as servedWorld from '@/services/world/served-world';
import { useBattleStore } from '@/stores/battle-store';
import { testDeploy } from '@/stores/battle-store.fixture';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import {
  fakeConnector,
  fakeEnsureWorld,
  fakeProgressRow,
  fakeStoredWorldOf,
} from '@/test-support/fake-player-server';
import { fakeStandAt, fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { usePortal } from './use-portal';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
  routeToLocation: vi.fn(async () => {}),
}));

const SCROLL = HEXOBJECT_KEYS.RETURN_SCROLL;
beforeEach(() => {
  setActivePinia(createPinia());
  vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
});

it('REQ-BOARD-013 applies the server portal closure after crossing an atlas exit', async () => {
  const hero = useHeroStore();
  const world = useWorldMapStore();
  const inventory = useHeroInventoryStore();
  hero.hero.id = 'hero-1';
  seedFakeSession('hero-1', { will: 20, skills: { a_crest: 1, a_teleport: 6 } });
  hero.loadKnowledge();
  inventory.hydrate();
  inventory.putToInventory(SCROLL, 1);
  fakeStandIn('silesia');
  world.goToLocation('silesia');
  const board = world.snapshot!;
  const map = fakeStoredWorldOf('silesia')!.map;
  const portalTarget = getHexNeighbors(board.heroCoordinates!).find((at) => {
    const tile = map.tileAt(at);
    return tile?.terrain === 'ground' && !tile.exit && !tokenIdOn(map, tile);
  })!;
  const opened = await sendWorldCommand('WORLD_PORTAL_OPEN', {
    expectedMapId: board.boardId,
    target: portalTarget,
  });
  expect(opened.ok).toBe(true);
  expect(hero.portal).not.toBeNull();
  const { target, from } = fakeConnector('silesia', 'N');
  fakeStandAt('silesia', from);
  world.goToLocation('silesia');

  const crossed = await world.stepOnServer(target);

  expect(crossed).toMatchObject({ ok: true, moved: true });
  expect(world.snapshot?.locationKey).toBe('silesia-north');
  expect(hero.portal).toBeNull();
  expect(fakeProgressRow().state.portal).toBeNull();
});

it('REQ-DELVE-009 asks about the projected cooldown before sending a flee', async () => {
  const hero = useHeroStore();
  const world = useWorldMapStore();
  const inventory = useHeroInventoryStore();
  hero.hero.id = 'hero-1';
  seedFakeSession('hero-1', { will: 20 });
  hero.loadKnowledge();
  inventory.hydrate();
  inventory.putToInventory(SCROLL, 1);
  fakeStandIn('cave');
  world.goToLocation('cave');
  const caveId = world.currentMapId!;
  applyDelveProjection({
    delveEntrances: {
      'silesia.10-3': { status: 'OPEN', inside: true, fleeUntilDay: 2, recommendedCapacity: 80 },
    },
  });
  const fight = battleWith([
    battleHero({ columnIndex: 9, rowIndex: 8 }, { id: hero.hero.id }),
    skeleton('enemy', { columnIndex: 10, rowIndex: 8 }),
  ]);
  const battle = useBattleStore();
  battle.deploy = testDeploy(projectBattleForViewer(fight, 'heroes').creatures);
  battle.projection = projectBattleForViewer(fight, 'heroes');
  const send = vi.spyOn(servedWorld, 'portalCommandOnServer').mockResolvedValue({
    ...refusedWorldCommand('', caveId),
    ok: true,
    reach: reachTreeOf([]),
    travel: { locationKey: 'camping', world: fakeEnsureWorld('camping') },
  });
  const portal = usePortal();
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal('confirm', confirm);

  try {
    expect(await portal.fleeDelve()).toEqual({ ok: false });
    expect(confirm).toHaveBeenCalledWith(i18n.global.t('delve.fleeConfirm', { n: 2 }));
    expect(send).not.toHaveBeenCalled();
    expect(battle.isOpen).toBe(true);
    expect(inventory.countItem(SCROLL)).toBe(1);

    expect(await portal.fleeDelve()).toEqual({ ok: true });
    expect(world.currentLocationKey).toBe('camping');
    expect(battle.isOpen).toBe(false);
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ mapId: caveId }),
      'WORLD_PORTAL_FLEE',
      { battleId: fight.id, closedUntilDay: 2 },
    );
  } finally {
    send.mockRestore();
    vi.unstubAllGlobals();
    applyDelveProjection({});
  }
});
