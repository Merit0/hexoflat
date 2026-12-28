import { heroCellOn } from '@/services/world/board-snapshot';
import { describe, expect, it, vi } from 'vitest';
import { projectWorldSnapshot, revealedCellsOf } from '@hexoflat/engine/world/client-projection';
import { isExplored } from '@hexoflat/engine/world/exploration-test-setup';
import { explorerOf } from '@hexoflat/engine/world/game-boards';
import { heroCellOf } from '@hexoflat/engine/world/hero-presence';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import { emptyInventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { emptyProgressState } from '@hexoflat/engine/aggregates/progress-state';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { stepWorld } from '@hexoflat/engine/world/world-commands';
import { worldResultOf } from '@/services/inventory/world-command-result';
import { parseBoardSnapshot, reachTreeOf, updateBoardSnapshot } from './board-snapshot';
import { installTravelledWorlds } from './served-world';

describe('world command snapshot', () => {
  it('REQ-MOVE-45 installs the destination reach from WORLD_TRAVEL', () => {
    const world = createServerWorld('silesia', 'destination', 'reach', 'hero', NO_GEAR, testGame());
    const via = heroCellOf(world)!;
    const [at] = getHexNeighbors(via);
    const reach = [{ at, via, steps: 1, cost: 1 }];
    const destination = { ...projectWorldSnapshot(world, 'PLAYER', []), reach };
    const arrive = vi.fn();
    const result = worldResultOf({
      commandId: 'WORLD_TRAVEL',
      result: 'applied',
      reach,
      revealed: [],
      hero: { mapId: destination.boardId, locationKey: destination.locationKey, coordinates: via },
      events: [],
      effects: [],
      aggregates: {},
      travel: { locationKey: destination.locationKey, world: destination },
    });

    installTravelledWorlds(result, arrive);

    expect(arrive).toHaveBeenCalledWith(
      expect.objectContaining({ boardId: destination.boardId, reach: reachTreeOf(reach, via) }),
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
      heroAt: heroCellOf(world)!,
      heroIds: [heroId],
      startItems: {},
    };
    const board = parseBoardSnapshot({
      ...projectWorldSnapshot(world, 'PLAYER', []),
      reach: [],
      engagement,
    });
    const response = {
      commandId: 'answer',
      result: 'applied' as const,
      reach: [],
      revealed: [],
      hero: {
        mapId: board.boardId,
        locationKey: board.locationKey,
        coordinates: heroCellOn(board),
      },
      effects: [],
      events: [],
      aggregates: {},
    };

    const preserved = worldResultOf(response);
    const cleared = worldResultOf({ ...response, engagement: null });
    if (!preserved.ok || !cleared.ok) throw new Error('Expected applied projection');

    expect(updateBoardSnapshot(board, preserved).engagement).toBe(board.engagement);
    expect(updateBoardSnapshot(board, cleared).engagement).toBeNull();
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
      ...projectWorldSnapshot(world, 'PLAYER', []),
      reach: [],
    });
    const { revealCount } = explorerOf(world.map);
    const neighbours = new Set(getHexNeighbors(heroCellOf(world)!).map(coordinateKey));
    const target = world.map.cells.find(
      (tile) =>
        neighbours.has(coordinateKey(tile.coordinates)) &&
        tile.cellType === 'ground' &&
        !tokenIdOn(world.map, tile) &&
        getHexNeighbors(tile.coordinates).some(
          (at) => world.map.tileAt(at) && !isExplored(world.map, at),
        ),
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
    const revealed = revealedCellsOf(
      outcome.world,
      explorerOf(outcome.world.map).cellsSince(revealCount),
      'PLAYER',
    );

    const updated = updateBoardSnapshot(snapshot, {
      reach: reachTreeOf([]),
      revealed,
      hero: outcome.progress.presence,
      engagement: null,
    });

    expect(revealed.length).toBeGreaterThan(0);
    expect(updated).toEqual({
      ...projectWorldSnapshot(outcome.world, 'PLAYER', []),
      reach: reachTreeOf([]),
    });
    expect(heroCellOn(snapshot)).not.toEqual(heroCellOn(updated));
  });
});
