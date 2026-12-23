import { isExplored, exploreCells } from './exploration-test-setup';
import { heroCellOf } from './hero-presence';
import { describe, expect, it } from 'vitest';
import { contentKey } from '../content/content-keys';
import type { CellTypeId } from '../boards/cell-type';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { NO_GEAR } from './hero-sight-test-setup';
import type HexMapModel from '../map/models/hex-map-model';
import { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { squadsSeeing } from '../squads/squad-state';
import { hexDistance } from '../utils/hex-utils';
import { projectWorldForClient } from './client-projection';
import { type ServerWorld } from './server-world';
import { applyWorldFixture, worldFixtureSchema } from './world-fixtures';
import { fixtureTokenId } from './token-ids-test-setup';
import {
  coverTestToken,
  placeNewTestToken,
  putTestToken,
  testBoard,
  testGame,
} from './game-boards-test-setup';
import { tokenIdOn } from './token-commands';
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
  const map = testBoard({ cells: tiles });
  exploreAllBut(map, watcher);
  putTestToken(
    map,
    watcher,
    HexObjectFactory.create(
      fixtureTokenId(contentKey('archer-watch'), watcher.coordinates),
      contentKey('archer-watch'),
    ),
  );
  world.map = map;
  teleportHero(world, { columnIndex: 1, rowIndex: 5 });
  return world;
}

function floor(
  columnIndex: number,
  rowIndex: number,
  cellType: CellTypeId = 'ground',
): HexTileModel {
  return new HexTileModel({ coordinates: { columnIndex, rowIndex }, cellType });
}

function exploreAllBut(map: HexMapModel, hidden: HexTileModel): void {
  exploreCells(
    map,
    ...map.cells.filter((tile) => tile !== hidden).map(({ coordinates }) => coordinates),
  );
}

describe('the e2e find-tokens fixture answers from the server map', () => {
  it('finds a token under fog that the client projection would not carry', () => {
    const world = createServerWorld('cave', 'find-map', 'seed', HERO, NO_GEAR, testGame());
    const hidden = world.map.cells.find((tile) => !isExplored(world.map, tile.coordinates))!;
    placeNewTestToken(world.map, hidden, HEXOBJECT_KEYS.CHEST);

    const { found } = find(world, HEXOBJECT_KEYS.CHEST)!;

    expect(found).toEqual([{ coordinates: hidden.coordinates, locked: false }]);
    const projected = projectWorldForClient(world, 'PLAYER').cells;
    expect(projected).toContainEqual({ kind: 'hidden', coordinates: hidden.coordinates });
  });

  it('reports a locked construction and ignores an object hidden under cover', () => {
    const world = createServerWorld('cave', 'lock-map', 'seed', HERO, NO_GEAR, testGame());
    const [locked, concealed] = world.map.cells.filter(
      (tile) => !isExplored(world.map, tile.coordinates) && tokenIdOn(world.map, tile) === null,
    );
    const gate = HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.DELVE_DESCENT, locked.coordinates),
      HEXOBJECT_KEYS.DELVE_DESCENT,
    );
    if (gate.groupType !== EHexobjectGroup.CONSTRUCTION) throw new Error('not a construction');
    gate.construction.isLocked = true;
    putTestToken(world.map, locked, gate);
    coverTestToken(
      world.map,
      concealed,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.DELVE_DESCENT, concealed.coordinates),
        HEXOBJECT_KEYS.DELVE_DESCENT,
      ),
    );
    const found = find(world, HEXOBJECT_KEYS.DELVE_DESCENT)!.found!;
    expect(found).toContainEqual({ coordinates: locked.coordinates, locked: true });
    expect(found.map(({ coordinates }) => coordinates)).not.toContainEqual(concealed.coordinates);
  });

  it('finds nothing for a key no object carries', () => {
    const world = createServerWorld('cave', 'none-map', 'seed', HERO, NO_GEAR, testGame());
    expect(find(world, 'delve-entry-quest')!.found).toEqual([]);
  });
});

describe('the e2e delve-step fixture answers from the server map', () => {
  it.each([false, true])(
    'avoids a hidden watcher zone unless the safe floor is blocked (blocked = %s)',
    (blocked) => {
      const world = createServerWorld('cave', 'step-map', 'seed', HERO, NO_GEAR, testGame());
      const arrival = floor(1, 11);
      const watched = floor(2, 11);
      const safe = floor(2, 12, blocked ? 'water' : 'ground');
      const watcher = floor(3, 9);
      const map = testBoard({ cells: [arrival, watched, safe, watcher] });
      exploreAllBut(map, watcher);
      putTestToken(
        map,
        watcher,
        HexObjectFactory.create(
          fixtureTokenId(contentKey('archer-watch'), watcher.coordinates),
          contentKey('archer-watch'),
        ),
      );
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

  it('reaches the target without entering the zone of a hidden watcher', () => {
    const world = openField({ columnIndex: 7, rowIndex: 3 });
    expect(routeBeside(world, target).some((at) => squadsSeeing(world.map, at).length > 0)).toBe(
      true,
    );
    for (let moves = 0; hexDistance(heroCellOf(world)!, target) > 1; moves += 1) {
      expect(moves).toBeLessThan(40);
      const [next] = stepToward(world, target).route!;
      expect(hexDistance(heroCellOf(world)!, next)).toBe(1);
      expect(squadsSeeing(world.map, next)).toEqual([]);
      teleportHero(world, next);
    }
  });

  it('gives no step when every hex beside the target is watched', () => {
    const world = openField({ columnIndex: 13, rowIndex: 4 });
    const answer = stepToward(world, target);
    expect(answer.route).toEqual([]);
    expect(answer.coordinates).toEqual(heroCellOf(world));
  });
});
