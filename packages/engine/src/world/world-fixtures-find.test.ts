import { describe, expect, it } from 'vitest';
import { contentKey } from '../content/content-keys';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import HexMapModel from '../map/models/hex-map-model';
import { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { squadsSeeing } from '../squads/squad-state';
import { hexDistance } from '../utils/hex-utils';
import { type ServerWorld } from './server-world';
import { applyWorldFixture, worldFixtureSchema } from './world-fixtures';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testCell, testGame, testTokens } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';

const HERO = 'hero-1';

function find(world: ServerWorld, key: string) {
  return applyWorldFixture(world, worldFixtureSchema.parse({ kind: 'find-tokens', key }));
}

function step(world: ServerWorld) {
  return applyWorldFixture(world, worldFixtureSchema.parse({ kind: 'delve-step' }));
}

function stepToward(world: ServerWorld, to: { columnIndex: number; rowIndex: number }) {
  return applyWorldFixture(world, worldFixtureSchema.parse({ kind: 'delve-step', to }))!;
}

function routeBeside(world: ServerWorld, to: { columnIndex: number; rowIndex: number }) {
  return applyWorldFixture(
    world,
    worldFixtureSchema.parse({ kind: 'route-to-hex', to, beside: true }),
  )!.route!;
}

function openField(watcherAt: { columnIndex: number; rowIndex: number }): ServerWorld {
  const world = createServerWorld('cave', 'field-map', 'seed', HERO, NO_GEAR, testGame());
  const tiles: HexTileModel[] = [];
  for (let columnIndex = 0; columnIndex <= 14; columnIndex += 1)
    for (let rowIndex = 0; rowIndex <= 10; rowIndex += 1) tiles.push(floor(columnIndex, rowIndex));
  const watcher = tiles.find(
    ({ coordinates }) =>
      coordinates.columnIndex === watcherAt.columnIndex &&
      coordinates.rowIndex === watcherAt.rowIndex,
  )!;
  watcher.isRevealed = false;
  const map = testTokens().adopt(new HexMapModel());
  putTestToken(
    map,
    watcher,
    HexObjectFactory.create(
      fixtureTokenId(contentKey('archer-watch'), watcher.coordinates),
      contentKey('archer-watch'),
    ),
  );
  map.tiles = tiles;
  world.map = map;
  teleportHero(world, { columnIndex: 1, rowIndex: 5 });
  return world;
}

function floor(columnIndex: number, rowIndex: number): HexTileModel {
  const tile = testCell();
  tile.coordinates = { columnIndex, rowIndex };
  tile.isRevealed = true;
  return tile;
}

describe('the e2e find-tokens fixture answers from the server map', () => {
  it.skip('finds a token under fog that the client projection would not carry', () => {
    const world = createServerWorld('cave', 'find-map', 'seed', HERO, NO_GEAR, testGame());
    const hidden = world.map.tiles.find((tile) => !tile.isRevealed && tokenOn(world.map, tile))!;
    const key = tokenOn(world.map, hidden)!.hexobjectKey;
    const found = find(world, key)!.found!.map(({ coordinates }) => coordinates);
    expect(found).toContainEqual(hidden.coordinates);
    expect(found).toHaveLength(
      world.map.tiles.filter((tile) => tokenOn(world.map, tile)?.hexobjectKey === key).length,
    );
  });

  it.skip('reports a locked construction and ignores an object hidden under cover', () => {
    const world = createServerWorld('cave', 'lock-map', 'seed', HERO, NO_GEAR, testGame());
    const [locked, covered] = world.map.tiles.filter(
      (tile) => !tile.isRevealed && tokenIdOn(world.map, tile) === null,
    );
    const gate = HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.DELVE_DESCENT, locked.coordinates),
      HEXOBJECT_KEYS.DELVE_DESCENT,
    );
    if (gate.groupType !== EHexobjectGroup.CONSTRUCTION) throw new Error('not a construction');
    gate.construction.isLocked = true;
    putTestToken(world.map, locked, gate);
    putTestToken(
      world.map,
      covered,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.DELVE_DESCENT, covered.coordinates),
        HEXOBJECT_KEYS.DELVE_DESCENT,
      ),
      'COVERED',
    );
    const found = find(world, HEXOBJECT_KEYS.DELVE_DESCENT)!.found!;
    expect(found).toContainEqual({ coordinates: locked.coordinates, locked: true });
    expect(found.map(({ coordinates }) => coordinates)).not.toContainEqual(covered.coordinates);
  });

  it.skip('finds nothing for a key no object carries', () => {
    const world = createServerWorld('cave', 'none-map', 'seed', HERO, NO_GEAR, testGame());
    expect(find(world, 'delve-entry-quest')!.found).toEqual([]);
  });
});

describe('the e2e delve-step fixture answers from the server map', () => {
  it.skip.each([false, true])(
    'avoids a hidden watcher zone unless the safe floor is blocked (blocked = %s)',
    (blocked) => {
      const world = createServerWorld('cave', 'step-map', 'seed', HERO, NO_GEAR, testGame());
      const arrival = floor(1, 11);
      const watched = floor(2, 11);
      const safe = floor(2, 12);
      safe.movementBlocked = blocked;
      const watcher = floor(3, 9);
      watcher.isRevealed = false;
      const map = testTokens().adopt(new HexMapModel());
      putTestToken(
        map,
        watcher,
        HexObjectFactory.create(
          fixtureTokenId(contentKey('archer-watch'), watcher.coordinates),
          contentKey('archer-watch'),
        ),
      );
      map.tiles = [arrival, watched, safe, watcher];
      world.map = map;
      teleportHero(world, arrival.coordinates);
      expect(step(world)!.coordinates).toEqual(blocked ? watched.coordinates : safe.coordinates);
    },
  );

  it('gives no step outside a delve', () => {
    const world = createServerWorld('silesia', 'surface-map', 'seed', HERO, NO_GEAR, testGame());
    expect(step(world)).toBeNull();
  });
});

describe('the e2e delve-step fixture walks toward a target past every squad zone', () => {
  const target = { columnIndex: 13, rowIndex: 5 };

  it.skip('reaches the target without entering the zone of a hidden watcher', () => {
    const world = openField({ columnIndex: 7, rowIndex: 3 });
    expect(routeBeside(world, target).some((at) => squadsSeeing(world.map, at).length > 0)).toBe(
      true,
    );
    for (let moves = 0; hexDistance(world.heroCoordinates!, target) > 1; moves += 1) {
      expect(moves).toBeLessThan(40);
      const [next] = stepToward(world, target).route!;
      expect(hexDistance(world.heroCoordinates!, next)).toBe(1);
      expect(squadsSeeing(world.map, next)).toEqual([]);
      teleportHero(world, next);
    }
  });

  it.skip('gives no step when every hex beside the target is watched', () => {
    const world = openField({ columnIndex: 13, rowIndex: 4 });
    const answer = stepToward(world, target);
    expect(answer.route).toEqual([]);
    expect(answer.coordinates).toEqual(world.heroCoordinates);
  });
});
