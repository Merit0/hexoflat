import { describe, expect, it } from 'vitest';
import { DESCEND, enter, move, NORTH } from '@hexoflat/engine/delves/delve-test-setup';
import { canEnter, HERO_STEP } from '@hexoflat/engine/boards/board-queries';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { asSquad, squadsSeeing } from '@hexoflat/engine/squads/squad-state';
import { createDelveWorld } from '@hexoflat/engine/world/delve-world';
import type { ServerWorld } from '@hexoflat/engine/world/server-world';
import { coordinateKey, getHexNeighbors, hexDistance } from '@hexoflat/engine/utils/hex-utils';
import { walkRoute } from './walk-route';
import { NO_GEAR } from '@hexoflat/engine/map/hero-fog-test-setup';

const BOSS = 'bone-court';
const MAX_STEPS = 120;

function bossLevel(secret: string): ServerWorld {
  const entered = enter(undefined, NORTH, { secret });
  const down = move(entered.delves, DESCEND, { secret });
  return createDelveWorld(down.delves.records[NORTH], 'hero-1', NO_GEAR);
}

function bossOf(world: ServerWorld): IHexCoordinates {
  const tile = world.map.tiles.find((candidate) => candidate.hexobject?.hexobjectKey === BOSS);
  if (!tile) throw new Error('no boss on this level');
  return tile.coordinates;
}

function approach(world: ServerWorld, from: IHexCoordinates, throughSquads: boolean) {
  return getHexNeighbors(bossOf(world))
    .map((neighbor) => walkRoute(world.map, from, neighbor, { throughSquads }))
    .filter((route): route is IHexCoordinates[] => !!route?.length)
    .sort((a, b) => a.length - b.length)[0];
}

function tileAt(world: ServerWorld, at: IHexCoordinates) {
  return world.map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(at))!;
}

describe('REQ-DELVE-015 the e2e walk to the boss', () => {
  it.each(['probe-7', 'probe-10', 'probe-11'])(
    'REQ-DELVE-015 %s reaches the boss only by fighting the squads on the way',
    (secret) => {
      const world = bossLevel(secret);
      let hero = world.heroCoordinates!;
      expect(approach(world, hero, false)).toBeUndefined();

      let battles = 0;
      for (let steps = 0; steps < MAX_STEPS && hexDistance(hero, bossOf(world)) > 1; steps += 1) {
        const [step] = approach(world, hero, true);
        const tile = tileAt(world, step);
        if (asSquad(tile.hexobject)) {
          expect(tile.hexobject!.hexobjectKey).not.toBe(BOSS);
          tile.hexobject = null;
          battles += 1;
          continue;
        }
        expect(
          canEnter(
            {
              coordinates: tile.coordinates,
              terrain: tile.terrain,
              movementBlocked: tile.movementBlocked,
              hexobject: tile.hexobject,
              isRevealed: true,
            },
            HERO_STEP,
          ),
        ).toBe(true);
        hero = step;
        for (const seen of squadsSeeing(world.map, hero)) {
          seen.tile.hexobject = null;
          battles += 1;
        }
      }
      expect(hexDistance(hero, bossOf(world))).toBe(1);
      expect(battles).toBeGreaterThan(0);
    },
  );
});
