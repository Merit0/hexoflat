import fixtures from './fixtures/delve-generation-v1.json';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { contentKey } from '../content/content-keys';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { BOARD_MODELS } from '../content/boards/models';
import type { StaticBoardDrawing } from '../content/boards/schemas';
import { DELVE_PROFILES, type DelveProfile } from '../content/delves';
import { delveProfileProblems } from '../content/delves/validate-delves';
import { EDimension } from '../dimensions/dimensions';
import { HEXOBJECT_KEYS as K } from '../registry/hexobjects-registry';
import { placedSquads } from '../squads/squad-state';
import { createDelveWorld } from '../world/delve-world';
import { delveLevelBoard } from './delve-levels';
import { emptyDelves, delveEntranceId, enterDelveLevel, openDelve } from './delve-record';
import type { DelveSimulationEntrance } from './delve-retreat-budget';
import { simulateDelves } from './simulate-delves';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from '../world/game-boards-test-setup';
import { tokenIdOn, tokenOn } from '../world/token-commands';

const recipes = {
  'audit-entry': { ...BOARD_MODELS['delve-entry'], id: 'audit-entry' },
  'audit-cave': { ...BOARD_MODELS['delve-cave'], id: 'audit-cave' },
  'audit-boss': { ...BOARD_MODELS['cave-boss'], id: 'audit-boss' },
};

const profile: DelveProfile = {
  ...DELVE_PROFILES[0],
  id: 'audit-delve',
  entryRecipe: 'audit-entry',
  caveRecipe: 'audit-cave',
  bossRecipe: 'audit-boss',
  caveLevels: [1, 1],
  chestChance: '1/1',
  guardedChestChance: '1/1',
  squads: [{ squad: contentKey('archer-watch'), spot: 'deep', minSteps: 3, guardsChest: true }],
};

const surface: StaticBoardDrawing = {
  id: 'silesia-north',
  dimension: EDimension.EARTH,
  background: '',
  legend: {
    C: { hexobjectKey: K.CAMPING_ENTRANCE },
    V: { hexobjectKey: K.CAVE_ENTRANCE, overrides: { delveProfileId: profile.id } },
  },
  rows: ['. . . . .', ' . . . . .', '. C . V .', ' . . . . .', '. . . . .'],
};
const entrance: DelveSimulationEntrance = {
  surface,
  hex: { columnIndex: 3, rowIndex: 2 },
  campRoute: { surfaceAccess: { columnIndex: 1, rowIndex: 2 }, outsideWill: 4 },
};

describe('a data-defined delve on another surface', () => {
  beforeEach(() => Object.assign(BOARD_MODELS, recipes));
  afterEach(() => {
    for (const id of Object.keys(recipes)) delete BOARD_MODELS[id];
  });

  it.skip('REQ-DELVE-001 validates all three recipe references and rejects two chest guards', () => {
    expect(delveProfileProblems(profile)).toEqual([]);
    const first = profile.squads[0];
    expect(
      delveProfileProblems({
        ...profile,
        squads: [first, { ...first, squad: K.LONE_SKELETON }],
      }).join(),
    ).toContain('only one squad can guard the chest');
    expect(delveProfileProblems({ ...profile, entryRecipe: 'missing-entry' })).toEqual([
      'unknown recipe "missing-entry"',
    ]);
  });

  it.skip('OBJECTS:delve-treasure and OBJECTS:squads build only the profile roster and its boss', () => {
    const heroId = 'audit-hero';
    const opened = openDelve(emptyDelves(), {
      profile,
      heroId,
      secret: 'audit-a3',
      entranceId: delveEntranceId(surface.id, entrance.hex),
    });
    const down = enterDelveLevel(opened.delves, opened.record, { heroId, index: 1 });
    const boss = enterDelveLevel(down.delves, down.record, { heroId, index: 2 });
    const [entry, cave, finale] = [opened, down, boss].map(({ record }) =>
      createDelveWorld(record, heroId, NO_GEAR, testGame()),
    );
    expect(entry.descriptor).toMatchObject({ recipeId: profile.entryRecipe });
    expect(cave.descriptor).toMatchObject({ recipeId: profile.caveRecipe });
    expect(finale.descriptor).toMatchObject({ recipeId: profile.bossRecipe });
    const chest = cave.map.tiles.find((tile) => tokenOn(cave.map, tile)?.hexobjectKey === K.CHEST);
    expect(chest ? tokenOn(cave.map, chest) : undefined).toBeTruthy();
    expect(placedSquads(cave.map).map(({ squad }) => squad)).toMatchObject([
      {
        hexobjectKey: contentKey('archer-watch'),
        creature: { guards: (chest && tokenIdOn(cave.map, chest)) ?? undefined },
      },
    ]);
    expect(
      placedSquads(finale.map)
        .map(({ squad }) => squad.hexobjectKey)
        .sort(),
    ).toEqual([contentKey('archer-watch'), K.BONE_COURT]);
  });

  it.skip('REQ-DELVE-019 simulates the explicit surface and camp route with the profile roster', () => {
    const options = { entrance, seeds: 4, seed: 'audit-a3' };
    const base = simulateDelves(profile, options);
    const detour = simulateDelves(profile, {
      ...options,
      entrance: { ...entrance, campRoute: { ...entrance.campRoute, outsideWill: 11 } },
    });
    const unguarded = simulateDelves(
      { ...profile, squads: [{ ...profile.squads[0], guardsChest: false }] },
      options,
    );
    expect(base.treasure.guardedChests).toBe(4);
    expect(base.levels.find(({ kind }) => kind === 'cave')?.squads?.max).toBe(1);
    expect(detour.totalWill).toEqual(base.totalWill);
    expect(detour.novice.roundTripWill.min).toBe(base.novice.roundTripWill.min + 7);
    expect(unguarded.treasure).toMatchObject({ chests: 4, guardedChests: 0, keys: 0 });
  });

  it.skip('REQ-DELVE-006 a level pinned to pipeline v1 retains its v1 roster', () => {
    const { recipe, params } = delveLevelBoard(profile, 'cave');
    const { map } = runBoardPipeline(recipe, {
      boardId: recipe.id,
      seed: 'delve-generation-v1',
      params: { ...params, delveRoster: fixtures[0].params.delveRoster },
      pipelineVersion: 1,
      game: testGame(),
    });
    expect(
      placedSquads(map)
        .map(({ squad }) => squad.hexobjectKey)
        .sort(),
    ).toEqual([K.LONE_SKELETON, K.SKELETON_PACK]);
  });
});
