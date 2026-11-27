import type { PipelineBoard } from '../boards/pipeline/run-board-pipeline';
import { DELVE_LOCATION, type DelveProfile } from '../content/delves';
import { EHexActionType } from '../enums/hex-action-type';
import { KNOWLEDGE_RULES } from '../knowledge/math';
import { cloneWorldField, seekerFieldView } from '../quests/cloned-field';
import { seekerCardOf, seekerCleanWill } from '../quests/seeker-content';
import { generateTrail } from '../quests/trail';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { pickRandom } from '../utils/random';
import { deriveStream } from '../utils/random-seeded';
import {
  arrivalTiles,
  budgetBoard,
  budgetObject,
  nominalActionWill,
  shortestBudgetRoute,
  type DelveLegCost,
} from './delve-will-budget';

const { CAVE_EXIT, DELVE_DESCENT, DELVE_ENTRY_QUEST } = HEXOBJECT_KEYS;

export function measureDelveEntry(
  built: PipelineBoard,
  profile: DelveProfile,
  seed: string,
  retreatWill: number,
) {
  const { map, descriptor } = built;
  const card = seekerCardOf(
    pickRandom(profile.entryQuests, deriveStream(seed, 'entry-quest')) ?? '',
  );
  if (!card) throw new Error(`Unknown entry quest for ${profile.id}`);
  const board = budgetBoard(map);
  const marker = budgetObject(map, DELVE_ENTRY_QUEST);
  const up = arrivalTiles(board, budgetObject(map, CAVE_EXIT));
  const down = board.adjacent.get(budgetObject(map, DELVE_DESCENT)) ?? [];
  const stands = arrivalTiles(board, marker).map((at) => ({
    at,
    back: shortestBudgetRoute(board, at, up, { opened: marker })?.steps ?? Infinity,
    forward: shortestBudgetRoute(board, at, down, { opened: marker })?.steps ?? Infinity,
  }));
  const field = seekerFieldView(
    cloneWorldField({ map, descriptor, locationKey: DELVE_LOCATION }, marker.coordinates),
  );
  const trailSeed = deriveStream(seed, 'entry-quest-run').state.seed;
  const viable = new Map<typeof marker, boolean>();
  const hasTrail = (at: typeof marker) => {
    if (!viable.has(at)) {
      const random = deriveStream(trailSeed, `quest:${card.id}:trail`);
      viable.set(at, !!generateTrail(field, at.coordinates, card.params.steps, random));
    }
    return viable.get(at) === true;
  };
  const questWill =
    seekerCleanWill(card) + nominalActionWill(DELVE_ENTRY_QUEST, EHexActionType.OPEN);
  const descentWill = nominalActionWill(DELVE_DESCENT, EHexActionType.ENTER);
  const { startingWill, worldStepCost } = KNOWLEDGE_RULES;
  const legs: DelveLegCost[] = [];
  let noviceCompletes = up.length > 0;
  let noviceWill = 0;
  for (const origin of up) {
    const options = stands.map(({ at, back, forward }) => {
      const walk = shortestBudgetRoute(board, origin, [at])?.steps ?? Infinity;
      return {
        at,
        onward: walk + forward,
        roundTrip: questWill + retreatWill + (walk + back) * worldStepCost,
      };
    });
    const onward = Math.min(...options.map((option) => option.onward));
    if (!Number.isFinite(onward))
      throw new Error(`No route through the entry quest for ${profile.id}`);
    legs.push({
      steps: onward + card.params.steps,
      will: onward * worldStepCost + questWill + descentWill,
      fights: 0,
    });
    noviceWill = Math.max(noviceWill, Math.min(...options.map((option) => option.roundTrip)));
    if (noviceCompletes)
      noviceCompletes = options
        .sort((a, b) => a.roundTrip - b.roundTrip)
        .some(({ at, roundTrip }) => roundTrip <= startingWill && hasTrail(at));
  }
  return { legs, noviceCompletes, noviceWill };
}
