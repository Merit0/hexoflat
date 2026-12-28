import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, type EffectScope } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { sentCommands } from '@/test-support/fake-player-server';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useHeroPortalExpiry } from './use-hero-portal-expiry';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);

const LIFETIME_MS = 300_000;
let scope: EffectScope;
let world: ReturnType<typeof useWorldMapStore>;

const requests = () =>
  sentCommands.filter(({ command }) => command.type === 'WORLD_EXPIRE_PORTAL').length;

async function serve(portalExpiry?: { originId: string; remainingMs: number }): Promise<void> {
  world.swapMap({ kind: 'updated', served: { ...world.snapshot!, portalExpiry } });
  await nextTick();
}

beforeEach(() => {
  setActivePinia(createPinia());
  seedFakeSession('hero-1');
  fakeStandIn('camping');
  world = useWorldMapStore();
  world.goToLocation('camping');
  vi.spyOn(world, 'refetchWorld').mockResolvedValue();
  vi.useFakeTimers();
  scope = effectScope();
  scope.run(useHeroPortalExpiry);
});

afterEach(() => {
  scope.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('REQ-RETURN-024 the web asks the server to close an old pair', () => {
  it('REQ-RETURN-024 asks once at the deadline across board updates', async () => {
    await serve({ originId: 'play:t1', remainingMs: LIFETIME_MS });
    await vi.advanceTimersByTimeAsync(LIFETIME_MS / 2);
    await serve({ originId: 'play:t1', remainingMs: LIFETIME_MS });
    await vi.advanceTimersByTimeAsync(LIFETIME_MS / 2 - 1);
    expect(requests()).toBe(0);

    await vi.advanceTimersByTimeAsync(1);

    expect(requests()).toBe(1);
  });

  it('REQ-RETURN-034 asks again after a refusal while the pair is still open', async () => {
    await serve({ originId: 'play:t1', remainingMs: 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(requests()).toBe(1);

    await vi.advanceTimersByTimeAsync(5000);
    expect(requests()).toBe(2);

    await serve();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(requests()).toBe(2);
  });

  it('REQ-RETURN-034 asks nothing after the board is closed', async () => {
    await serve({ originId: 'play:t1', remainingMs: 1000 });
    scope.stop();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(requests()).toBe(0);
  });
});
