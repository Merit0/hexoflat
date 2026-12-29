import type {
  ITwoSidedState,
  TBackOutcome,
  THexobject,
} from '../abstraction/hexobject-abstraction';
import { backOf, backPoolOf } from '../content/content-accessors';
import type { TBackPool } from '../content/content-schema';
import type { RandomNumberGenerator } from '../utils/random';
import { deriveStream } from '../utils/random-seeded';
import { pickWeightedIndex } from '../utils/weighted-pick';

type Sided = Pick<THexobject, 'hexobjectKey' | 'twoSided'>;

export function drawOutcome({ entries }: TBackPool, random: RandomNumberGenerator): TBackOutcome {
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

export function outcomeOf(
  token: Sided & Pick<THexobject, 'id'>,
  worldSeed: string,
): TBackOutcome | null {
  const assigned = assignedOutcomeOf(token);
  const back = backOf(token.hexobjectKey);
  if (assigned || back?.type !== 'POOL') return assigned;
  const stream = deriveStream(worldSeed, `back-outcome:${token.hexobjectKey}:${token.id}`);
  return drawOutcome(backPoolOf(back.poolId), stream);
}

export function withOutcome(
  token: THexobject,
  twoSided: ITwoSidedState,
  worldSeed: string | undefined,
): ITwoSidedState | null {
  if (assignedOutcomeOf(token)) return twoSided;
  const outcome = worldSeed ? outcomeOf(token, worldSeed) : null;
  return outcome && { ...twoSided, outcome };
}
