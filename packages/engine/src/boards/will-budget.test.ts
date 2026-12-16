import { describe, expect, it } from 'vitest';
import { buildStaticBoard } from './build-static-board';
import { measureBoard } from './measure-board';
import { runBoardPipeline } from './pipeline/run-board-pipeline';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { DELVE_PROFILES } from '../content/delves';
import { DELVE_LEVEL_KINDS, delveLevelBoard } from '../delves/delve-levels';
import { measureDelveLegs, nominalActionWill } from '../delves/delve-will-budget';
import { EHexActionType } from '../enums/hex-action-type';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { testGame } from '../world/game-boards-test-setup';

const SEEDS = 500;

describe('Will budget of a delve (REQ-BOARD-008)', () => {
  const silesia = measureBoard(
    buildStaticBoard(SILESIA_BOARD, undefined, testGame()).map,
    HEXOBJECT_KEYS.CAMPING_ENTRANCE,
  );
  const toCave = silesia.stepsToObject[HEXOBJECT_KEYS.CAVE_ENTRANCE] as number;

  it.skip('silesia puts the cave entrance within 4 steps of the camping entrance', () => {
    expect(toCave).toBeGreaterThanOrEqual(0);
    expect(toCave).toBeLessThanOrEqual(4);
  });

  it('REQ-BOARD-008 a squad on the route costs its content SCOUT and ATTACK Will', () => {
    for (const squad of [
      HEXOBJECT_KEYS.BONE_COURT,
      HEXOBJECT_KEYS.SKELETON_PACK,
      HEXOBJECT_KEYS.LONE_SKELETON,
    ]) {
      expect(nominalActionWill(squad, EHexActionType.SCOUT)).toBe(1);
      expect(nominalActionWill(squad, EHexActionType.ATTACK)).toBe(2);
    }
    expect(nominalActionWill(HEXOBJECT_KEYS.DELVE_DESCENT, EHexActionType.ENTER)).toBe(
      nominalActionWill(HEXOBJECT_KEYS.CAVE_ENTRANCE, EHexActionType.ENTER),
    );
  });

  it.skip.each(DELVE_PROFILES.map((profile) => [profile.id, profile] as const))(
    `REQ-BOARD-008 %s: on ${SEEDS} seeds every leg from an arrival hex to the next descent fits recommendedCapacity`,
    (_id, profile) => {
      let fought = 0;
      for (let i = 0; i < SEEDS; i += 1) {
        for (const kind of DELVE_LEVEL_KINDS) {
          const { recipe, params } = delveLevelBoard(profile, kind);
          const seed = `budget-${kind}-${i}`;
          const { map } = runBoardPipeline(recipe, {
            boardId: recipe.id,
            seed,
            params,
            game: testGame(),
          });
          const boss = kind === 'boss';
          const legs = measureDelveLegs(
            map,
            boss ? HEXOBJECT_KEYS.DELVE_EXIT_PORTAL : HEXOBJECT_KEYS.DELVE_DESCENT,
            boss ? profile.boss.squad : undefined,
          );
          expect(legs.length, seed).toBeGreaterThan(0);
          for (const { will, fights } of legs) {
            expect(will, seed).toBeLessThanOrEqual(profile.recommendedCapacity);
            fought += fights;
          }
        }
      }
      expect(fought).toBeGreaterThan(0);
    },
    120_000,
  );
});
