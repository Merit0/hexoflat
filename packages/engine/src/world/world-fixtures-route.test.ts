import { describe, expect, it } from 'vitest';
import { canEnter, HERO_STEP } from '../boards/board-queries';
import { DESCEND, enter, move, NORTH } from '../delves/delve-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { asSquad, squadsSeeing } from '../squads/squad-state';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { createDelveWorld } from './delve-world';
import { type ServerWorld } from './server-world';
import { createServerWorld } from './open-board';
import { applyWorldFixture, worldFixtureSchema } from './world-fixtures';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenOn } from './token-commands';
import { teleportHero, withTestHeroBack } from './hero-presence-test-setup';

const BOSS = 'bone-court';
const MAX_STEPS = 120;
const EAST_PASSAGE_TOP = { columnIndex: 17, rowIndex: 7 };

function tileAt(world: ServerWorld, at: IHexCoordinates) {
  return world.map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(at))!;
}

function enterableOnServer(world: ServerWorld, at: IHexCoordinates): boolean {
  const tile = tileAt(world, at);
  return canEnter(
    {
      coordinates: tile.coordinates,
      terrain: tile.terrain,
      movementBlocked: tile.movementBlocked,
      hexobject: tokenOn(world.map, tile),
      isRevealed: true,
    },
    HERO_STEP,
  );
}

function routeTo(world: ServerWorld, to: IHexCoordinates, beside = false, throughSquads = false) {
  return applyWorldFixture(
    world,
    worldFixtureSchema.parse({ kind: 'route-to-hex', to, beside, throughSquads }),
  )?.route;
}

function bossLevel(secret: string): ServerWorld {
  const entered = enter(undefined, NORTH, { secret });
  const down = move(entered.delves, DESCEND, { secret });
  return withTestHeroBack(
    createDelveWorld(down.delves.records[NORTH], 'hero-1', NO_GEAR, testGame()),
  );
}

function bossOf(world: ServerWorld): IHexCoordinates {
  const tile = world.map.tiles.find(
    (candidate) => tokenOn(world.map, candidate)?.hexobjectKey === BOSS,
  );
  if (!tile) throw new Error('no boss on this level');
  return tile.coordinates;
}

describe('the e2e route-to-hex fixture answers from the server map', () => {
  it('REQ-BOARD-013 routes across fog only over hexes the server lets the hero enter', () => {
    const world = createServerWorld('silesia', 'route-map', 'seed', 'hero-1', NO_GEAR, testGame());
    const route = routeTo(world, EAST_PASSAGE_TOP)!;
    expect(route.at(-1)).toEqual(EAST_PASSAGE_TOP);
    let from = world.heroCoordinates!;
    for (const step of route) {
      expect(hexDistance(from, step)).toBe(1);
      expect(enterableOnServer(world, step)).toBe(true);
      from = step;
    }
    const hiddenBlockers = world.map.tiles.filter(
      (tile) => !tile.isRevealed && !enterableOnServer(world, tile.coordinates),
    );
    expect(hiddenBlockers.length).toBeGreaterThan(0);
  });

  it('routes beside a hex and refuses an unreachable one', () => {
    const world = createServerWorld('silesia', 'route-map', 'seed', 'hero-1', NO_GEAR, testGame());
    const route = routeTo(world, EAST_PASSAGE_TOP, true)!;
    expect(hexDistance(route.at(-1)!, EAST_PASSAGE_TOP)).toBe(1);
    const walled = world.map.tiles.find((tile) => !enterableOnServer(world, tile.coordinates))!;
    expect(routeTo(world, walled.coordinates)).toBeUndefined();
  });

  it('refuses extra fields and a fractional hex', () => {
    const to = { columnIndex: 1, rowIndex: 1 };
    expect(worldFixtureSchema.safeParse({ kind: 'route-to-hex', to, extra: 1 }).success).toBe(
      false,
    );
    expect(
      worldFixtureSchema.safeParse({ kind: 'route-to-hex', to: { columnIndex: 1.5, rowIndex: 1 } })
        .success,
    ).toBe(false);
  });

  it.each(['probe-7', 'probe-10', 'probe-11'])(
    'REQ-DELVE-015 %s reaches the boss only by fighting the squads on the way',
    (secret) => {
      const world = bossLevel(secret);
      expect(routeTo(world, bossOf(world), true)).toBeUndefined();

      let battles = 0;
      for (
        let steps = 0;
        steps < MAX_STEPS && hexDistance(world.heroCoordinates!, bossOf(world)) > 1;
        steps += 1
      ) {
        const [step] = routeTo(world, bossOf(world), true, true)!;
        const tile = tileAt(world, step);
        if (asSquad(tokenOn(world.map, tile))) {
          expect(tokenOn(world.map, tile)!.hexobjectKey).not.toBe(BOSS);
          putTestToken(world.map, tile, null);
          battles += 1;
          continue;
        }
        expect(enterableOnServer(world, step)).toBe(true);
        teleportHero(world, step);
        for (const seen of squadsSeeing(world.map, step)) {
          putTestToken(world.map, seen.tile, null);
          battles += 1;
        }
      }
      expect(hexDistance(world.heroCoordinates!, bossOf(world))).toBe(1);
      expect(battles).toBeGreaterThan(0);
    },
  );
});
