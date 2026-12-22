import { isExplored } from './exploration-test-setup';
import { heroCellOf } from './hero-presence';
import { savedBoardOf } from './saved-board-test-setup';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { emptyInventoryState } from '../inventory/inventory-state';
import { EHexActionType } from '../enums/hex-action-type';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { getHexNeighbors } from '../utils/hex-utils';
import { NO_GEAR } from './hero-sight-test-setup';
import { testGame } from './game-boards-test-setup';
import { actWorld, stepWorld, type WorldRun } from './index';
import { createServerWorld } from './hero-presence-test-setup';
import type { ServerWorld } from './server-world';
import { AMBUSH } from './engagement-test-setup';
import { tokenIdOn } from './token-commands';

const HERO = 'hero-1';
const SEED = 'expedition-seed';

function run(world: ServerWorld): WorldRun {
  return {
    world,
    progress: emptyProgressState(HERO),
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now: 1_000,
  };
}

function bytes(target: WorldRun): string {
  return JSON.stringify({
    world: savedBoardOf(target.world),
    progress: target.progress,
    inventory: target.inventory,
  });
}

function worldInAmbush(): ServerWorld {
  const world = createServerWorld('silesia', 'map-1', SEED, HERO, NO_GEAR, testGame());
  world.engagement = AMBUSH;
  return world;
}

function beside(world: ServerWorld) {
  return getHexNeighbors(heroCellOf(world)!)[0];
}

describe('REQ-SYS-01 world turn (characterization)', () => {
  it('REQ-SYS-01 a step during an ambush is refused BATTLE_OPEN and changes nothing', () => {
    const target = run(worldInAmbush());
    const before = bytes(target);
    expect(stepWorld(target, beside(target.world))).toMatchObject({
      ok: false,
      code: 'BATTLE_OPEN',
    });
    expect(bytes(target)).toBe(before);
  });

  it('REQ-SYS-01 an action during an ambush is refused BATTLE_OPEN and changes nothing', () => {
    const target = run(worldInAmbush());
    const before = bytes(target);
    const outcome = actWorld(target, {
      heroId: HERO,
      coordinates: beside(target.world),
      actionType: EHexActionType.TAKE,
      toolKey: HEXOBJECT_KEYS.HAND,
      now: 1_000,
    });
    expect(outcome).toMatchObject({ ok: false, code: 'BATTLE_OPEN' });
    expect(bytes(target)).toBe(before);
  });

  it('REQ-SYS-02 a refused step and a refused action change nothing', () => {
    const world = createServerWorld('silesia', 'map-1', SEED, HERO, NO_GEAR, testGame());
    const target = run(world);
    const before = bytes(target);
    const far = { columnIndex: 0, rowIndex: 0 };
    expect(stepWorld(target, far)).toMatchObject({ ok: false, code: 'INVALID_STEP' });
    expect(
      actWorld(target, {
        heroId: HERO,
        coordinates: far,
        actionType: EHexActionType.TAKE,
        toolKey: HEXOBJECT_KEYS.HAND,
        now: 1_000,
      }),
    ).toMatchObject({ ok: false, code: 'TOO_FAR' });
    expect(bytes(target)).toBe(before);
  });

  it('REQ-SYS-02 a step refused for too little Will changes nothing', () => {
    const world = createServerWorld('silesia', 'map-1', SEED, HERO, NO_GEAR, testGame());
    const target = run(world);
    target.progress.knowledge.current = 0;
    const free = getHexNeighbors(heroCellOf(world)!).find((hex) => {
      const tile = world.map.cells.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return (
        tile &&
        isExplored(world.map, tile.coordinates) &&
        tokenIdOn(world.map, tile) === null &&
        tile.cellType === 'ground'
      );
    })!;
    const before = bytes(target);
    expect(stepWorld(target, free)).toMatchObject({ ok: false, code: 'INSUFFICIENT_WILL' });
    expect(bytes(target)).toBe(before);
  });
});
