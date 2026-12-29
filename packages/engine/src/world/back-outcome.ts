import type {
  ITwoSidedState,
  TBackOutcome,
  THexobject,
} from '../abstraction/hexobject-abstraction';
import { backOf, backOutcomeOf, backPoolOf } from '../content/content-accessors';
import type { TBackPool, TPoolOutcome } from '../content/content-schema';
import type { RandomNumberGenerator } from '../utils/random';
import { deriveStream } from '../utils/random-seeded';
import { pickWeightedIndex } from '../utils/weighted-pick';

type Sided = Pick<THexobject, 'hexobjectKey' | 'twoSided'>;

export function drawOutcome({ entries }: TBackPool, random: RandomNumberGenerator): TPoolOutcome {
  const index = pickWeightedIndex(
    entries.map(({ weight }) => weight),
    random,
  );
  if (index === null) throw new Error('BACK_POOL_EMPTY: no outcome to draw');
  return entries[index].outcome;
}

export function assignedOutcomeOf({ hexobjectKey, twoSided }: Sided): TBackOutcome | null {
  const back = backOf(hexobjectKey);
  return back?.type === 'TOKEN' ? back : (twoSided?.outcome ?? null);
}

function drawnOutcomeOf(
  { id, hexobjectKey }: Pick<THexobject, 'id' | 'hexobjectKey'>,
  worldSeed: string,
): TPoolOutcome | null {
  const back = backOf(hexobjectKey);
  if (back?.type !== 'POOL') return null;
  const stream = deriveStream(worldSeed, `back-outcome:${hexobjectKey}:${id}`);
  return drawOutcome(backPoolOf(back.poolId), stream);
}

export function outcomeOf(
  token: Sided & Pick<THexobject, 'id'>,
  worldSeed: string,
): TBackOutcome | null {
  const assigned = assignedOutcomeOf(token);
  if (assigned) return assigned;
  const drawn = drawnOutcomeOf(token, worldSeed);
  return drawn && backOutcomeOf(drawn);
}

export function withOutcome(
  token: THexobject,
  twoSided: ITwoSidedState,
  worldSeed: string | undefined,
): ITwoSidedState | null {
  if (assignedOutcomeOf(token)) return twoSided;
  const drawn = worldSeed ? drawnOutcomeOf(token, worldSeed) : null;
  if (!drawn) return null;
  const outcome = backOutcomeOf(drawn);
  const initial = drawn.type === 'TOKEN' ? drawn.initialState : undefined;
  const back = twoSided.back ?? structuredClone(initial);
  const lifecycle = drawn.type === 'TOKEN' ? drawn.lifecycle : undefined;
  return {
    ...twoSided,
    outcome,
    ...(back ? { back } : {}),
    ...(lifecycle ? { lifecycle: { ...lifecycle } } : {}),
  };
}
