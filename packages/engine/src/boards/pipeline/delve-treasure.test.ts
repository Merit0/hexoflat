import { describe, expect, it } from 'vitest';
import { EHexobjectGroup } from '../../abstraction/hexobject-abstraction';
import { DELVE_PROFILES } from '../../content/delves';
import { delveLevelBoard } from '../../delves/delve-levels';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { placedSquads } from '../../squads/squad-state';
import { hexDistance } from '../../utils/hex-utils';
import { runBoardPipeline } from './run-board-pipeline';
import { testGame } from '../../world/game-boards-test-setup';
import { tokenOn } from '../../world/token-commands';

const { CHEST, DELVE_DESCENT } = HEXOBJECT_KEYS;

describe('OBJECTS:delve-treasure', () => {
  it.skip.each([
    ['0/1', '1/1', false, false],
    ['1/1', '0/1', true, false],
    ['1/1', '1/1', true, true],
  ] as const)(
    'rolls chest %s and guards %s from the profile',
    (chestChance, guardedChestChance, chest, guards) => {
      const profile = { ...DELVE_PROFILES[0], chestChance, guardedChestChance };
      const { recipe, params } = delveLevelBoard(profile, 'cave');
      const { map } = runBoardPipeline(recipe, {
        boardId: recipe.id,
        seed: 'delve-treasure',
        params,
        game: testGame(),
      });
      expect(map.cells.some((tile) => tokenOn(map, tile)?.hexobjectKey === CHEST)).toBe(chest);
      expect(placedSquads(map).some(({ squad }) => !!squad.creature.guards)).toBe(guards);
    },
  );

  it.skip.each(DELVE_PROFILES)(
    'REQ-DELVE-013 and REQ-DELVE-014 $id: reachable guarded chests and locked descents on 500 seeds',
    (profile) => {
      const { recipe, params } = delveLevelBoard(profile, 'cave');
      const cases = new Set<string>();
      for (let n = 0; n < 500; n += 1) {
        const seed = `delve-treasure-${n}`;
        const { map, measures } = runBoardPipeline(recipe, {
          boardId: recipe.id,
          seed,
          params,
          game: testGame(),
        });
        const chests = map.cells.filter((tile) => tokenOn(map, tile)?.hexobjectKey === CHEST);
        const descent = map.cells
          .map((tile) => tokenOn(map, tile))
          .find((token) => token?.hexobjectKey === DELVE_DESCENT);
        const guards = placedSquads(map).filter(({ squad }) => !!squad.creature.guards);
        expect(chests.length, seed).toBeLessThanOrEqual(1);
        expect(descent?.groupType, seed).toBe(EHexobjectGroup.CONSTRUCTION);
        expect(
          descent?.groupType === EHexobjectGroup.CONSTRUCTION && !!descent.construction.isLocked,
          seed,
        ).toBe(guards.length > 0);
        for (const { squad, tile } of guards) {
          expect(tokenOn(map, chests[0])?.id, seed).toBe(squad.creature.guards);
          expect(hexDistance(chests[0].coordinates, tile.coordinates), seed).toBe(1);
          expect(measures?.stepsToObject[CHEST], seed).toEqual(expect.any(Number));
        }
        cases.add(guards.length ? 'guarded' : chests.length ? 'chest' : 'empty');
      }
      if (profile.chestChance === '1/2' && profile.guardedChestChance === '1/3')
        expect(cases).toEqual(new Set(['guarded', 'chest', 'empty']));
    },
    120_000,
  );
});
