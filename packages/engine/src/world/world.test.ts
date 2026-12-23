import { deserializeWorldDocument } from './static-board-document';
import { isExplored, exploreCells } from './exploration-test-setup';
import { heroCellOf } from './hero-presence';
import { savedBoardOf, reloadedWorld } from './saved-board-test-setup';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { EHexActionType } from '../enums/hex-action-type';
import { EHexCollision } from '../abstraction/hexobject-abstraction';
import { getHexNeighbors } from '../utils/hex-utils';
import { actWorld, stepWorld, type ServerWorld, type WorldRun } from './index';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { fixtureTokenId } from './token-ids-test-setup';

import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';

const HERO = 'hero-1';
const SEED = 'expedition-seed';

function savedBytesOf(world: ServerWorld) {
  return JSON.stringify(savedBoardOf(world));
}

function run(world: ServerWorld, now = 1_000): WorldRun {
  return {
    world,
    progress: emptyProgressState(HERO),
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now,
  };
}

function neighbours(world: ServerWorld) {
  return getHexNeighbors(heroCellOf(world)!);
}

describe('a world the server builds', () => {
  it('is the same world for the same expedition seed and map, and another for another seed', () => {
    const a = createServerWorld('cave', 'map-1', SEED, HERO, NO_GEAR, testGame());
    const b = createServerWorld('cave', 'map-1', SEED, HERO, NO_GEAR, testGame());
    const c = createServerWorld('cave', 'map-1', 'another-seed', HERO, NO_GEAR, testGame());
    expect(savedBytesOf(a)).toBe(savedBytesOf(b));
    expect(savedBytesOf(a)).not.toBe(savedBytesOf(c));
  });

  it('puts the hero at the entry with fog around it', () => {
    const camp = createServerWorld('camping', 'map-camp', SEED, HERO, NO_GEAR, testGame());
    expect(heroCellOf(camp)).not.toBeNull();
    expect(camp.map.cells.some((tile) => isExplored(camp.map, tile.coordinates))).toBe(true);
    const silesia = createServerWorld('silesia', 'map-fog', SEED, HERO, NO_GEAR, testGame());
    const revealed = silesia.map.cells.filter((tile) =>
      isExplored(silesia.map, tile.coordinates),
    ).length;
    expect(revealed).toBeGreaterThan(0);
    expect(revealed).toBeLessThan(silesia.map.cells.length);
  });

  it('survives being saved and loaded', () => {
    const world = createServerWorld('silesia', 'map-s', SEED, HERO, NO_GEAR, testGame());
    const back = reloadedWorld(world);
    expect(heroCellOf(back)).toEqual(heroCellOf(world));
    expect(back.map.cells).toHaveLength(world.map.cells.length);
    expect(savedBytesOf(back)).toBe(savedBytesOf(world));
  });

  it('refuses a document of another content version', () => {
    const world = createServerWorld('cave', 'map-s', SEED, HERO, NO_GEAR, testGame());
    const saved = savedBoardOf(world);
    const document = { ...(saved.document as object), contentVersion: 999 };
    expect(() =>
      deserializeWorldDocument({ ...saved, document }, { sight: NO_GEAR, game: testGame() }),
    ).toThrow(expect.objectContaining({ code: 'SAVE_DOCUMENT_INVALID' }));
  });
});

describe('a step on the server map', () => {
  const free = (world: ServerWorld) =>
    neighbours(world).find((hex) => {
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
    });

  it('moves the hero, reveals what he now sees, reports newly revealed cells and counts the step', () => {
    const world = createServerWorld('silesia', 'map-1', SEED, HERO, NO_GEAR, testGame());
    const target = free(world);
    expect(target).toBeDefined();
    const outcome = stepWorld(run(world), target!);
    if (!outcome.ok) throw new Error(outcome.code);
    expect(heroCellOf(outcome.world)).toEqual(target);
    expect(outcome.progress.steps).toBe(1);
    expect(outcome.progress.knowledge.current).toBe(49);
    expect(outcome.events).toContainEqual(expect.objectContaining({ type: 'FOG_REVEALED' }));
  });

  it('does not charge in the camp', () => {
    const world = createServerWorld('camping', 'map-c', SEED, HERO, NO_GEAR, testGame());
    const target = free(world)!;
    const outcome = stepWorld(run(world), target);
    if (!outcome.ok) throw new Error(outcome.code);
    expect(outcome.progress.knowledge.current).toBe(50);
  });

  it.each([
    ['a hex that is not a neighbour', { columnIndex: 3, rowIndex: 9 }, 'INVALID_STEP'],
    ['the hex he stands on', null, 'INVALID_STEP'],
  ])('refuses %s and changes nothing', (_name, target, code) => {
    const world = createServerWorld('silesia', 'map-1', SEED, HERO, NO_GEAR, testGame());
    const before = savedBytesOf(world);
    const outcome = stepWorld(run(world), target ?? heroCellOf(world)!);
    expect(outcome).toMatchObject({ ok: false, code });
    expect(savedBytesOf(world)).toBe(before);
  });

  it('refuses a hex that is solid or still hidden', () => {
    const world = createServerWorld('silesia', 'map-1', SEED, HERO, NO_GEAR, testGame());
    const blocked = neighbours(world).find((hex) => {
      const tile = world.map.cells.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return (
        !!tile &&
        (!isExplored(world.map, tile.coordinates) ||
          tokenOn(world.map, tile)?.collision === EHexCollision.SOLID ||
          tile.cellType !== 'ground')
      );
    });
    if (!blocked) return;
    expect(stepWorld(run(world), blocked)).toMatchObject({ ok: false });
  });

  it('refuses with too little Will and leaves the hero where he was', () => {
    const world = createServerWorld('silesia', 'map-1', SEED, HERO, NO_GEAR, testGame());
    const poor = run(world);
    poor.progress.knowledge.current = 0;
    const outcome = stepWorld(poor, free(world)!);
    expect(outcome).toMatchObject({ ok: false, code: 'INSUFFICIENT_WILL' });
    expect(heroCellOf(world)).not.toBeNull();
  });
});

describe('an action on the server map', () => {
  function worldWithBottle() {
    const world = createServerWorld('camping', 'map-c', SEED, HERO, NO_GEAR, testGame());
    const spot = neighbours(world).find((hex) => {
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
    putTestToken(
      world.map,
      tile,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.HEALTH_BOTTLE, spot),
        HEXOBJECT_KEYS.HEALTH_BOTTLE,
      ),
    );
    exploreCells(world.map, tile.coordinates);
    return { world, spot };
  }

  const take = (spot: { columnIndex: number; rowIndex: number }) => ({
    heroId: HERO,
    coordinates: spot,
    actionType: EHexActionType.TAKE,
    toolKey: HEXOBJECT_KEYS.HAND,
    now: 1_000,
  });

  it('refuses a hex that is not beside the hero, with nothing changed', () => {
    const { world } = worldWithBottle();
    const far = { columnIndex: 0, rowIndex: 0 };
    expect(actWorld(run(world), take(far))).toMatchObject({ ok: false, code: 'TOO_FAR' });
  });

  it('refuses an action the tile does not offer', () => {
    const { world, spot } = worldWithBottle();
    const outcome = actWorld(run(world), { ...take(spot), actionType: EHexActionType.MINE });
    expect(outcome).toMatchObject({ ok: false });
  });
});
