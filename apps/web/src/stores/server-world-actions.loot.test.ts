import { InvalidWorldResponseError } from '@/services/inventory/world-command-result';
import { projectWorldSnapshot } from '@hexoflat/engine/world/client-projection';
import { serializeWorld } from '@hexoflat/engine/world/server-world';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { NO_GEAR } from '@hexoflat/engine/map/hero-fog-test-setup';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { parseBoardSnapshot, reachTreeOf } from '@/services/world/board-snapshot';
import { describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { WorldCommandResult } from '@/services/inventory/inventory-sync';
import { applyWorldResultAction, type ServerWorldHost } from './server-world-actions';

function setup() {
  setActivePinia(createPinia());
  const world = createServerWorld(
    'camping',
    'map-client',
    'client-seed',
    'hero-1',
    NO_GEAR,
    testGame(),
  );
  const snapshot = parseBoardSnapshot(projectWorldSnapshot(serializeWorld(world), 'PLAYER', []));
  const host = {
    currentMapId: snapshot.boardId,
    currentLocationKey: snapshot.locationKey,
    markTilesDirty: vi.fn(),
    snapshot,
    swapMap: vi.fn<ServerWorldHost['swapMap']>(),
    refetchWorld: vi.fn(async () => {}),
  };
  const hero = { heroCoordinates: snapshot.heroCoordinates, hero: { name: 'Test' } };
  const result = {
    ok: true,
    reach: reachTreeOf([]),
    revealed: [],
    hero: null,
    events: [],
    effects: [],
    engagement: null,
    steps: [],
    serverNowMs: null,
  } satisfies WorldCommandResult;
  return { host, hero, result };
}

describe('world response projection', () => {
  it('REQ-WB-1f applies the hero position supplied by the server', () => {
    const { host, hero, result } = setup();
    const coordinates = { columnIndex: 2, rowIndex: 3 };

    applyWorldResultAction(host, hero, {
      ...result,
      hero: { locationKey: host.currentLocationKey, mapId: host.currentMapId, coordinates },
    });

    const [swap] = host.swapMap.mock.calls[0] ?? [];
    expect(swap).toMatchObject({ kind: 'updated', served: { heroCoordinates: coordinates } });
  });

  it.each([
    { kind: 'lockTool', coordinates: { columnIndex: 2, rowIndex: 3 }, endsAt: 0 },
    { kind: 'unlockTool' },
  ] as const)(
    'REQ-WORLD-EFFECT-01 rejects $kind while world tool kinds are suspended',
    (effect) => {
      const { host, hero, result } = setup();

      expect(() =>
        applyWorldResultAction(host, hero, {
          ...result,
          effects: [effect],
        }),
      ).toThrow(InvalidWorldResponseError);
    },
  );

  it('REQ-WB-1f refetches exactly once for a replay and applies no board update', () => {
    const { host, hero, result } = setup();

    applyWorldResultAction(host, hero, { ...result, replayed: true });

    expect(host.refetchWorld).toHaveBeenCalledTimes(1);
    expect(host.swapMap).not.toHaveBeenCalled();
    expect(host.markTilesDirty).not.toHaveBeenCalled();
  });
});
