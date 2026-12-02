import { describe, expect, it } from 'vitest';
import { openDelveAt } from '../delves/delve-record';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { inside, through } from './delve-world-test-setup';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { applyWorldFixture, delveSeedFixtureSchema, pinDelveSeed } from './world-fixtures';

const { BONE_COURT, DELVE_DESCENT } = HEXOBJECT_KEYS;

function keysOn(run: {
  world: { map: { tiles: { hexobject: { hexobjectKey: string } | null }[] } };
}) {
  return run.world.map.tiles.flatMap(({ hexobject }) =>
    hexobject ? [hexobject.hexobjectKey] : [],
  );
}

describe('the e2e pin-delve-seed fixture fixes the levels below the entry', () => {
  it.each([
    ['delve-boss-on-level-2', ['entry', 'boss'], BONE_COURT],
    ['delve-cave-on-level-2', ['entry', 'cave', 'boss'], DELVE_DESCENT],
  ])('seed %s plans %j and level 2 shows %s', (seed, kinds, key) => {
    const table = inside();
    const pinned = pinDelveSeed(table.run.progress, delveSeedFixtureSchema.parse({ seed }).seed)!;
    const record = openDelveAt(pinned.delves, table.run.world.mapId)!;
    expect(record.seed).toBe(seed);
    expect(record.levels.map(({ kind }) => kind)).toEqual(kinds);
    expect(record.levels[0]).toEqual(
      openDelveAt(table.run.progress.delves, table.run.world.mapId)!.levels[0],
    );
    const { run } = through(table, { ...table.run, progress: pinned }, DELVE_DESCENT);
    expect(keysOn(run)).toContain(key);
  });

  it('refuses once a level below the entry is built', () => {
    const table = inside();
    const { run } = through(table, table.run, DELVE_DESCENT);
    expect(pinDelveSeed(run.progress, 'delve-boss-on-level-2')).toBeNull();
  });

  it('refuses outside a delve', () => {
    const table = inside();
    expect(
      pinDelveSeed({ ...table.run.progress, presence: null }, 'delve-boss-on-level-2'),
    ).toBeNull();
  });
});

describe('the e2e solve-entry-puzzle fixture walks the secret path on the server', () => {
  it('reveals the descent in place and leaves the hero beside it', () => {
    const { world } = inside().run;
    const puzzle = world.entryPuzzle!;
    expect(keysOn({ world })).not.toContain(DELVE_DESCENT);
    const solved = applyWorldFixture(world, { kind: 'solve-entry-puzzle' })!;
    expect(solved.route).toEqual(puzzle.trail);
    expect(world.heroCoordinates).toEqual(puzzle.trail.at(-1));
    expect(world.entryPuzzle!.solved).toBe(puzzle.trail.length);
    const descent = world.map.tiles.find(
      ({ hexobject }) => hexobject?.hexobjectKey === DELVE_DESCENT,
    )!;
    expect(coordinateKey(descent.coordinates)).toBe(coordinateKey(puzzle.descent));
    expect(descent.isRevealed).toBe(true);
    expect(hexDistance(descent.coordinates, world.heroCoordinates!)).toBe(1);
    expect(applyWorldFixture(world, { kind: 'solve-entry-puzzle' })).toBeNull();
  });
});
