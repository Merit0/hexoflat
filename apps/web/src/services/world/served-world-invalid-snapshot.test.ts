import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { apiClient } from '@/api/client';
import { cachedServerWorld } from '@/services/player/world-sync';
import { fakeEnsureWorld } from '@/test-support/fake-player-server';
import { fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { InvalidBoardSnapshotError, reachTreeOf } from './board-snapshot';
import { installTravelledWorlds, refetchServedWorld } from './served-world';
import {
  refusedWorldCommand,
  type WorldCommandResult,
} from '@/services/inventory/world-command-result';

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
const HERO = 'hero-invalid-snapshot';

function malformedGet() {
  vi.mocked(apiClient.get).mockResolvedValueOnce({
    ...fakeEnsureWorld('camping'),
    unexpected: true,
  });
}

function malformedEnsure() {
  vi.mocked(apiClient.post).mockResolvedValueOnce({
    ...fakeEnsureWorld('camping'),
    unexpected: true,
  });
}

function travelResult(travel: unknown, touched: unknown[]): WorldCommandResult {
  return {
    ...refusedWorldCommand('NONE'),
    ok: true,
    reach: reachTreeOf([]),
    code: undefined,
    travel: { locationKey: 'camping', world: travel },
    touched: touched.map((world) => ({ locationKey: 'silesia', world })),
  };
}

beforeEach(() => {
  setActivePinia(createPinia());
  seedFakeSession(HERO);
  vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
});

describe('refetching the served world with a malformed board snapshot', () => {
  it('REQ-CMD-04 resolves null instead of rejecting when GET and ensure are both malformed', async () => {
    fakeStandIn('camping');
    malformedGet();
    malformedEnsure();

    await expect(refetchServedWorld()).resolves.toBeNull();
  });
});

describe('installing travelled worlds', () => {
  it('REQ-CMD-04 caches no snapshot when one touched snapshot is malformed', () => {
    const silesiaBefore = cachedServerWorld('silesia');
    const campingBefore = cachedServerWorld('camping');
    const destination = fakeEnsureWorld('camping');
    const result = travelResult(destination, [
      fakeEnsureWorld('silesia'),
      { ...fakeEnsureWorld('silesia'), unexpected: true },
    ]);

    expect(() => installTravelledWorlds(result)).toThrow(InvalidBoardSnapshotError);

    expect(cachedServerWorld('camping')).toBe(campingBefore);
    expect(cachedServerWorld('silesia')).toBe(silesiaBefore);
  });
});
