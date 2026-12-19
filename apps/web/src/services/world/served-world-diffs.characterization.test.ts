import { describe, expect, it, vi } from 'vitest';
import { projectWorldForClient, revealedCellsOf } from '@hexoflat/engine/world/client-projection';
import { hiddenCellsOf } from '@hexoflat/engine/world/hero-sight-reveal';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { NO_GEAR } from '@hexoflat/engine/map/hero-fog-test-setup';
import { emptyInventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { emptyProgressState } from '@hexoflat/engine/aggregates/progress-state';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { serializeWorld } from '@hexoflat/engine/world/server-world';
import { stepWorld } from '@hexoflat/engine/world/world-commands';
import { worldResultOf } from '@/services/inventory/world-command-result';
import { parseBoardSnapshot, updateBoardSnapshot } from './board-snapshot';
import { applyWalk } from './apply-walk';
import { installTravelledWorlds } from './served-world';

describe('world command snapshot', () => {
  it.each([
    ['WORLD_MOVE_TO', applyWalk],
    ['ANSWER_EFFORT_STEP', applyWalk],
    ['WORLD_BATTLE(close)', updateBoardSnapshot],
  ] as const)('REQ-MOVE-45 replaces the held reach with the %s projection', (commandId, apply) => {
    const world = createServerWorld('silesia', 'reach', 'reach', 'hero', NO_GEAR, testGame());
    const via = world.heroCoordinates!;
    const [at, next] = getHexNeighbors(via);
    const board = parseBoardSnapshot({
      ...projectWorldForClient(serializeWorld(world), 'PLAYER'),
      reach: [{ at, via, steps: 1, cost: 1 }],
    });
    const reach = [{ at: next, via, steps: 1, cost: 0 }];
    const result = worldResultOf({
      commandId,
      result: 'applied',
      reach,
      revealed: [],
      hero: null,
      events: [],
      effects: [],
      aggregates: {},
    });

    expect(apply(board, result).reach).toEqual(reach);
  });

  it('REQ-MOVE-45 installs the destination reach from WORLD_TRAVEL', () => {
    const world = createServerWorld('silesia', 'destination', 'reach', 'hero', NO_GEAR, testGame());
    const via = world.heroCoordinates!;
    const [at] = getHexNeighbors(via);
    const reach = [{ at, via, steps: 1, cost: 1 }];
    const destination = { ...projectWorldForClient(serializeWorld(world), 'PLAYER'), reach };
    const arrive = vi.fn();
    const result = worldResultOf({
      commandId: 'WORLD_TRAVEL',
      result: 'applied',
      reach,
      revealed: [],
      hero: null,
      events: [],
      effects: [],
      aggregates: {},
      travel: { locationKey: destination.locationKey, world: destination },
    });

    installTravelledWorlds(result, arrive);

    expect(arrive).toHaveBeenCalledWith(
      expect.objectContaining({ boardId: destination.boardId, reach }),
    );
  });

  it('REQ-CMD-04 preserves engagement when the reply omits it and clears it on null', () => {
    const heroId = 'hero-1';
    const world = createServerWorld(
      'silesia',
      'map-engagement',
      'step-seed',
      heroId,
      NO_GEAR,
      testGame(),
    );
    const engagement = {
      ambush: false,
      heroAt: world.heroCoordinates!,
      heroIds: [heroId],
      startItems: {},
    };
    const board = parseBoardSnapshot({
      ...projectWorldForClient(serializeWorld(world), 'PLAYER'),
      reach: [],
      engagement,
    });
    const response = {
      commandId: 'answer',
      result: 'applied' as const,
      revealed: [],
      hero: null,
      effects: [],
      events: [],
      aggregates: {},
    };

    expect(updateBoardSnapshot(board, worldResultOf(response)).engagement).toBe(board.engagement);
    expect(
      updateBoardSnapshot(board, worldResultOf({ ...response, engagement: null })).engagement,
    ).toBeNull();
  });

  it('REQ-CMD-04 applies the revealed cells and server position to the held snapshot', () => {
    const heroId = 'hero-1';
    const world = createServerWorld(
      'silesia',
      'map-step',
      'step-seed',
      heroId,
      NO_GEAR,
      testGame(),
    );
    const snapshot = parseBoardSnapshot({
      ...projectWorldForClient(serializeWorld(world), 'PLAYER'),
      reach: [],
    });
    const hidden = hiddenCellsOf(world.map);
    const neighbours = new Set(getHexNeighbors(world.heroCoordinates!).map(coordinateKey));
    const target = world.map.tiles.find(
      (tile) =>
        neighbours.has(coordinateKey(tile.coordinates)) &&
        tile.terrain === 'ground' &&
        !tokenIdOn(world.map, tile) &&
        getHexNeighbors(tile.coordinates).some((at) => hidden.has(coordinateKey(at))),
    )!.coordinates;
    const outcome = stepWorld(
      {
        world,
        progress: emptyProgressState(heroId),
        inventory: emptyInventoryState(heroId),
        heroId,
        now: 1_000,
      },
      target,
    );
    if (!outcome.ok) throw new Error(outcome.code);
    const revealed = revealedCellsOf(outcome.world, hidden, 'PLAYER');

    const updated = updateBoardSnapshot(snapshot, {
      ok: true,
      revealed,
      hero: outcome.progress.presence,
      engagement: null,
      events: [],
      effects: [],
      steps: [],
      serverNowMs: null,
    });

    expect(revealed.length).toBeGreaterThan(0);
    expect(updated).toEqual({
      ...projectWorldForClient(serializeWorld(outcome.world), 'PLAYER'),
      reach: [],
    });
    expect(snapshot.heroCoordinates).not.toEqual(updated.heroCoordinates);
  });
});
