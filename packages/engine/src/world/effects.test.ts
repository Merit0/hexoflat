import { exploreCells } from './exploration-test-setup';
import { heroCellOf } from './hero-presence';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { getHexNeighbors } from '../utils/hex-utils';
import { actWorld, type ServerWorld, type WorldRun } from './index';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { fixtureTokenId } from './token-ids-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenIdOn } from './token-commands';

const HERO = 'hero-1';

function run(world: ServerWorld, now: number): WorldRun {
  return {
    world,
    progress: emptyProgressState(HERO),
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now,
  };
}

function act(
  world: ServerWorld,
  spot: { columnIndex: number; rowIndex: number },
  actionType: EHexActionType,
  toolKey: string,
) {
  return actWorld(run(world, 1_000), {
    heroId: HERO,
    coordinates: spot,
    actionType,
    toolKey,
    now: 1_000,
  });
}

describe('what an action costs, from content and the location only', () => {
  function atCave(key: THexobjectKey) {
    const world = createServerWorld('silesia', 'map-cost', 'seed', HERO, NO_GEAR, testGame());
    const spot = getHexNeighbors(heroCellOf(world)!).find((hex) => {
      const tile = world.map.cells.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return !!tile && tokenIdOn(world.map, tile) === null && tile.cellType === 'ground';
    })!;
    const tile = world.map.cells.find(
      (t) =>
        t.coordinates.columnIndex === spot.columnIndex && t.coordinates.rowIndex === spot.rowIndex,
    )!;
    putTestToken(world.map, tile, HexObjectFactory.create(fixtureTokenId(key, spot), key));
    exploreCells(world.map, tile.coordinates);
    return { world, spot };
  }

  it('charges the 2 Will printed on the cave entrance, together with the action', () => {
    const { world, spot } = atCave(HEXOBJECT_KEYS.CAVE_ENTRANCE);
    const outcome = act(world, spot, EHexActionType.ENTER, HEXOBJECT_KEYS.HAND);
    if (!outcome.ok) throw new Error(outcome.code);
    expect(outcome.progress.knowledge.current).toBe(48);
  });

  it('refuses with too little Will and changes nothing', () => {
    const { world, spot } = atCave(HEXOBJECT_KEYS.CAVE_ENTRANCE);
    const poor = run(world, 1_000);
    poor.progress.knowledge.current = 1;
    const outcome = actWorld(poor, {
      heroId: HERO,
      coordinates: spot,
      actionType: EHexActionType.ENTER,
      toolKey: HEXOBJECT_KEYS.HAND,
      now: 1_000,
    });
    expect(outcome).toMatchObject({ ok: false, code: 'ACTION_REJECTED', effects: [] });
    expect(poor.progress.knowledge.current).toBe(1);
  });
});
