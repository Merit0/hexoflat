import type { PipelineBoard } from '../boards/pipeline/run-board-pipeline';
import type { DelveProfile } from '../content/delves';
import { EHexActionType } from '../enums/hex-action-type';
import { KNOWLEDGE_RULES } from '../knowledge/math';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { delveLevelBoard, delveLevelSeed } from './delve-levels';
import { descentKeyOf } from './delve-level-keys';
import {
  arrivalTiles,
  budgetBoard,
  budgetObject,
  nominalActionWill,
  shortestBudgetRoute,
} from './delve-will-budget';
import { createSecretPath } from './secret-path';

const { CAVE_EXIT, DELVE_DESCENT } = HEXOBJECT_KEYS;

export function measureDelveEntry(
  { map }: PipelineBoard,
  profile: DelveProfile,
  seed: string,
  retreatWill: number,
) {
  const board = budgetBoard(map);
  const up = arrivalTiles(map, board, budgetObject(map, CAVE_EXIT));
  const byHex = new Map(map.cells.map((tile) => [coordinateKey(tile.coordinates), tile]));
  const descentWill = nominalActionWill(DELVE_DESCENT, EHexActionType.ENTER);
  const { startingWill, worldStepCost } = KNOWLEDGE_RULES;
  const legs = [];
  let noviceWill = 0;
  for (const origin of up) {
    const puzzle = createSecretPath(
      map,
      origin.coordinates,
      profile.entryPuzzle,
      delveLevelSeed(seed, 0),
      descentKeyOf(delveLevelBoard(profile, 'entry').recipe),
    );
    if (!puzzle)
      throw new Error(`No secret path for ${profile.id} at ${coordinateKey(origin.coordinates)}`);
    const steps = puzzle.trail.length;
    const last = byHex.get(coordinateKey(puzzle.trail[steps - 1]))!;
    const back = shortestBudgetRoute(board, last, up)?.steps ?? Infinity;
    noviceWill = Math.max(noviceWill, retreatWill + (steps + back) * worldStepCost);
    legs.push({ steps, will: steps * worldStepCost + descentWill, fights: 0 });
  }
  return { legs, noviceCompletes: up.length > 0 && noviceWill <= startingWill, noviceWill };
}
