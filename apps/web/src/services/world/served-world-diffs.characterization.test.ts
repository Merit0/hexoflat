import { describe, expect, it } from 'vitest';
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

describe('world command snapshot', () => {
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
    const snapshot = parseBoardSnapshot(projectWorldForClient(serializeWorld(world), 'PLAYER'));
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
    expect(updated).toEqual(projectWorldForClient(serializeWorld(outcome.world), 'PLAYER'));
    expect(snapshot.heroCoordinates).not.toEqual(updated.heroCoordinates);
  });
});
