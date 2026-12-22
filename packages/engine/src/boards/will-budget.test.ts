import { describe, expect, it } from 'vitest';
import { buildStaticBoard } from './build-static-board';
import { measureBoard } from './measure-board';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { nominalActionWill } from '../delves/delve-will-budget';
import { EHexActionType } from '../enums/hex-action-type';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { testGame } from '../world/game-boards-test-setup';

describe('Will budget of a delve (REQ-BOARD-008)', () => {
  const silesia = measureBoard(
    buildStaticBoard(SILESIA_BOARD, undefined, testGame()).cells,
    HEXOBJECT_KEYS.CAMPING_ENTRANCE,
  );
  const toCave = silesia.stepsToObject[HEXOBJECT_KEYS.CAVE_ENTRANCE] as number;

  it('silesia puts the cave entrance within 4 steps of the camping entrance', () => {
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
});
