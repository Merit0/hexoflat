import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { sha256Hex } from '@hexoflat/engine/utils/hash/sha256';
import { fogInventory } from '@hexoflat/engine/world/hero-sight-test-setup';
import { fakeInventoryRow } from '@/test-support/fake-player-server';
import { fakeBoardSnapshot, fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import type { BoardSnapshot } from '@/services/world/board-snapshot';
import { useHeroStore } from './hero-store';
import { useWorldMapStore } from './world-map-store';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
  isViewingWorldLocation: vi.fn(() => false),
  routeToLocation: vi.fn(async () => {}),
  replaceLocationRoute: vi.fn(async () => {}),
}));

const HERO = 'hero-fog';
const FIRST_STEP = { columnIndex: 8, rowIndex: 2 };

function revealedDigest({ cells }: BoardSnapshot): string {
  const keys = cells
    .filter((cell) => cell.kind === 'revealed')
    .map(({ coordinates }) => coordinateKey(coordinates))
    .sort();
  return `${keys.length}:${sha256Hex(keys.join('|')).slice(0, 12)}`;
}

function startInSilesia() {
  const hero = useHeroStore();
  hero.hero.id = HERO;
  seedFakeSession(HERO, { will: 400 });
  fakeStandIn('silesia');
  const world = useWorldMapStore();
  world.bootstrapWorld();
  return world;
}

describe('REQ-GEN-FOG-08 static board fog', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setActivePinia(createPinia());
    let uuid = 0;
    vi.spyOn(crypto, 'randomUUID').mockImplementation(
      () => `00000000-0000-4000-8000-${String((uuid += 1)).padStart(12, '0')}` as const,
    );
    vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
  });

  it('REQ-GEN-FOG-08 shows the server’s starting fog on entry', () => {
    const world = startInSilesia();

    expect(world.snapshot!.cells).toEqual(fakeBoardSnapshot('silesia').cells);
    expect(revealedDigest(world.snapshot!)).toBe('58:dcd2daf0934f');
  });

  it.each([
    [0, '61:7979f2d014d4'],
    [2, '81:af84cb7298db'],
  ])(
    'REQ-GEN-FOG-08 applies server fog immediately after a step with sight bonus %i',
    async (bonus, digest) => {
      const world = startInSilesia();
      fakeInventoryRow().state.equip = { ...fogInventory(bonus).equip };

      const result = await world.stepOnServer(FIRST_STEP);

      expect(result.ok, result.code).toBe(true);
      expect(revealedDigest(world.snapshot!)).toBe(digest);
    },
  );
});
