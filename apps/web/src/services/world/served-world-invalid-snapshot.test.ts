import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { QuestProjection } from '@hexoflat/engine/quests/projection';
import { apiClient } from '@/api/client';
import { PlayerSocket, type PlayerEnvelope } from '@/services/player/player-socket';
import { cachedServerWorld } from '@/services/player/world-sync';
import { returnFromQuest } from '@/services/quests/quest-run-commands';
import { applyQuestRun, resetQuestRun } from '@/services/quests/quest-run-projection';
import { resetDelves } from '@/services/delves/reset-delves';
import { fakeEnsureWorld, fakePresence, snapshot } from '@/test-support/fake-player-server';
import { fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { useQuestRunActions } from '@/composables/use-quest-run-actions';
import { useWorldMapStore } from '@/stores/world-map-store';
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
vi.mock('@/services/quests/quest-run-commands', () => ({
  giveUpQuest: vi.fn(),
  pauseQuest: vi.fn(),
  openQuestChest: vi.fn(),
  pickUpQuestLoot: vi.fn(),
  returnFromQuest: vi.fn(),
  startSeekerQuest: vi.fn(),
  stepQuest: vi.fn(),
  stepQuestBack: vi.fn(),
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

function standIn(locationKey: 'silesia' | 'camping') {
  fakeStandIn(locationKey);
  const world = useWorldMapStore();
  world.goToLocation(locationKey);
  return world;
}

function replayedReset() {
  vi.spyOn(PlayerSocket.prototype, 'sendWorld').mockImplementationOnce((envelope: PlayerEnvelope) =>
    Promise.resolve({
      commandId: envelope.commandId,
      result: 'applied' as const,
      replayed: true,
      reach: [],
      revealed: [],
      hero: fakePresence(),
      effects: [],
      events: [],
      aggregates: snapshot().aggregates,
    }),
  );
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
  resetQuestRun();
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

  it('REQ-CMD-04 leaving the quest field after a malformed GET snapshot shows the held location', async () => {
    standIn('silesia');
    applyQuestRun({ phase: 'collect' } as QuestProjection);
    vi.mocked(returnFromQuest).mockImplementation(() => {
      fakeStandIn('camping');
      resetQuestRun();
      return Promise.resolve({ ok: true });
    });
    malformedGet();

    await expect(useQuestRunActions().returnToCamp()).resolves.toBe(true);

    expect(useWorldMapStore().currentLocationKey).toBe('camping');
    expect(useWorldMapStore().snapshot?.boardId).toBe(fakeEnsureWorld('camping').boardId);
  });

  it('REQ-CMD-04 leaving the quest field still ends when every refetch is malformed', async () => {
    standIn('silesia');
    applyQuestRun({ phase: 'collect' } as QuestProjection);
    vi.mocked(returnFromQuest).mockImplementation(() => {
      fakeStandIn('camping');
      resetQuestRun();
      return Promise.resolve({ ok: true });
    });
    malformedGet();
    malformedEnsure();

    await expect(useQuestRunActions().returnToCamp()).resolves.toBe(true);

    expect(useWorldMapStore().currentLocationKey).toBe('camping');
  });

  it('REQ-CMD-04 a replayed delve reset recovers a malformed GET snapshot from ensure', async () => {
    standIn('camping');
    replayedReset();
    malformedGet();

    await expect(resetDelves()).resolves.toBe(true);

    expect(useWorldMapStore().currentLocationKey).toBe('camping');
  });

  it('REQ-CMD-04 a replayed delve reset ends without a rejection when every refetch is malformed', async () => {
    standIn('camping');
    replayedReset();
    malformedGet();
    malformedEnsure();

    await expect(resetDelves()).resolves.toBe(false);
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
