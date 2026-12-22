import { describe, expect, it } from 'vitest';
import { openDelveAt } from '../delves/delve-record';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { game, inside, through, travel } from './delve-world-test-setup';
import { coordinateKey, getHexNeighbors, hexDistance } from '../utils/hex-utils';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { applyWorldFixture, delveSeedFixtureSchema, pinDelveSeed } from './world-fixtures';
import { concealedTokenOn, tokenIdOn, tokenOn } from './token-commands';
import type HexMapModel from '../map/models/hex-map-model';
import { teleportHero } from './hero-presence-test-setup';

const { BONE_COURT, DELVE_DESCENT } = HEXOBJECT_KEYS;

function keysOn(run: { world: { map: HexMapModel } }) {
  return run.world.map.cells.flatMap((tile) => {
    const hexobject = tokenOn(run.world.map, tile);
    return hexobject ? [hexobject.hexobjectKey] : [];
  });
}

describe('the e2e pin-delve-seed fixture fixes the levels below the entry', () => {
  it.skip.each([
    ['delve-boss-on-level-2', ['entry', 'boss'], BONE_COURT],
    ['delve-cave-on-level-2', ['entry', 'cave', 'boss'], DELVE_DESCENT],
  ])('seed %s plans %j and level 2 shows %s', (seed, kinds, key) => {
    const table = inside();
    const pinned = pinDelveSeed(table.run.progress, delveSeedFixtureSchema.parse({ seed }).seed)!;
    const record = openDelveAt(pinned.delves, table.run.world.map.id)!;
    expect(record.seed).toBe(seed);
    expect(record.levels.map(({ kind }) => kind)).toEqual(kinds);
    expect(record.levels[0]).toEqual(
      openDelveAt(table.run.progress.delves, table.run.world.map.id)!.levels[0],
    );
    const { run } = through(table, { ...table.run, progress: pinned }, DELVE_DESCENT);
    expect(keysOn(run)).toContain(key);
  });

  it.skip('refuses once a level below the entry is built', () => {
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
  it.skip('reveals the descent in place and leaves the hero beside it', () => {
    const { world } = inside().run;
    const puzzle = world.entryPuzzle!;
    expect(keysOn({ world })).not.toContain(DELVE_DESCENT);
    const solved = applyWorldFixture(world, { kind: 'solve-entry-puzzle' })!;
    expect(solved.route).toEqual(puzzle.trail);
    expect(world.heroCoordinates).toEqual(puzzle.trail.at(-1));
    expect(world.entryPuzzle!.solved).toBe(puzzle.trail.length);
    const descent = world.map.cells.find(
      (tile) => tokenOn(world.map, tile)?.hexobjectKey === DELVE_DESCENT,
    )!;
    expect(coordinateKey(descent.coordinates)).toBe(coordinateKey(puzzle.descent));
    expect(descent.isRevealed).toBe(true);
    expect(hexDistance(descent.coordinates, world.heroCoordinates!)).toBe(1);
    expect(applyWorldFixture(world, { kind: 'solve-entry-puzzle' })).toBeNull();
  });
});

describe('the seed of the e2e flee spec', () => {
  const GUARDED_KEY_SEED = 'delve-guarded-key-8';
  const SPEC = 'apps/playwright/e2e/slow/board/delve-flee.spec.ts';
  const NORTH_ENTRANCE = { columnIndex: 10, rowIndex: 3 };
  const CHEST = { columnIndex: 4, rowIndex: 13 };

  it.skip(`REQ-JR-11 seed ${GUARDED_KEY_SEED} gives level 2 a locked descent and one chest at (4,13)`, () => {
    const table = game();
    const surface = table.run.world;
    teleportHero(
      surface,
      getHexNeighbors(NORTH_ENTRANCE).find((hex) => {
        const tile = surface.map.cells.find(
          (t) => coordinateKey(t.coordinates) === coordinateKey(hex),
        );
        return tile?.cellType === 'ground' && tokenIdOn(surface.map, tile) === null;
      }),
    );
    surface.map.cells.find(
      ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(NORTH_ENTRANCE),
    )!.isRevealed = true;
    const out = travel(table.run, NORTH_ENTRANCE);
    table.save(out.destination);
    const pinned = pinDelveSeed(out.progress, GUARDED_KEY_SEED)!;
    applyWorldFixture(out.destination, { kind: 'solve-entry-puzzle' });
    const { run } = through(
      table,
      { ...table.run, world: out.destination, progress: pinned, inventory: out.inventory },
      DELVE_DESCENT,
    );
    const placed = (key: string) =>
      run.world.map.cells.filter(
        (tile) =>
          (concealedTokenOn(run.world.map, tile) ?? tokenOn(run.world.map, tile))?.hexobjectKey ===
          key,
      );
    const descent = placed(DELVE_DESCENT).map(
      (tile) => concealedTokenOn(run.world.map, tile) ?? tokenOn(run.world.map, tile),
    );
    const why = `seed ${GUARDED_KEY_SEED} no longer builds the level 2 that ${SPEC} needs: pick a new seed for DelveFeature.takeTheGuardedKeyOnLevelTwo`;
    expect(openDelveAt(run.progress.delves, run.world.map.id)?.currentLevel, why).toBe(1);
    expect(
      descent.map((object) =>
        object?.groupType === EHexobjectGroup.CONSTRUCTION ? object.construction.isLocked : null,
      ),
      why,
    ).toEqual([true]);
    expect(
      placed('chest').map(({ coordinates }) => coordinates),
      why,
    ).toEqual([CHEST]);
  });
});
