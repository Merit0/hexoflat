import { sendWorldCommand } from '@/services/inventory/inventory-sync';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import {
  fakeConnector,
  fakeProgressRow,
  fakeStoredWorldOf,
} from '@/test-support/fake-player-server';
import { fakeStandAt, fakeStandIn, seedFakeSession } from '@/test-support/fake-session';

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
    return tile?.cellType === 'ground' && !tile.mapConnector && !tokenIdOn(map, tile);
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
