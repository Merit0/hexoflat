import type { THexobjectKey } from '../registry/hexobjects-registry';
import { ENABLED_TOKEN_KINDS } from '../world/enabled-token-kinds';
import { backKindFailures, type BackKindFailureCode } from './back-face-rules';
import { BACK_POOLS, type TBackPools } from './back-pools.content';
import { CONTENT, type TContentCatalogue } from './content-map';
import { backPoolSchema, type TContentDefinition, type TPoolOutcome } from './content-schema';
import { knownDelveProfile } from './delves';
import { leadsToDelve } from './delves/validate-delves';

export type BackFaceFailureCode =
  | BackKindFailureCode
  | 'BACK_DISABLED'
  | 'BACK_PROFILE_MISSING'
  | 'BACK_PROFILE_UNKNOWN'
  | 'BACK_STATE_UNSUPPORTED'
  | 'BACK_LIFECYCLE_UNSUPPORTED';

type TwoSides = NonNullable<TContentDefinition['twoSided']>;

function possibleKindsOf({ back }: TwoSides, pools: TBackPools): THexobjectKey[] {
  if (back.type === 'TOKEN') return [back.hexobjectKey];
  const pool = backPoolSchema.safeParse(pools[back.poolId]);
  const outcomes = pool.success ? pool.data.entries.map(({ outcome }) => outcome) : [];
  const kinds = outcomes.flatMap((outcome) =>
    outcome.type === 'TOKEN' ? [outcome.hexobjectKey] : [],
  );
  return [...new Set(kinds)];
}

function frontFailures(
  front: TContentDefinition,
  content: TContentCatalogue,
  enabled: ReadonlySet<string>,
  pools: TBackPools,
): string[] {
  const { twoSided, hexobjectKey } = front;
  if (!twoSided) return [];
  const { back } = twoSided;
  if (back.type === 'POOL' && !Object.hasOwn(pools, back.poolId))
    return [`BACK_UNKNOWN_POOL: [${hexobjectKey}] names no pool "${back.poolId}"`];
  return possibleKindsOf(twoSided, pools).flatMap((kind) => {
    const codes: BackFaceFailureCode[] = backKindFailures(front, kind, content);
    const isKnown = Object.hasOwn(content, kind);
    if (isKnown && enabled.has(hexobjectKey) && !enabled.has(kind)) codes.push('BACK_DISABLED');
    return codes.map((code) => `${code}: [${hexobjectKey}] cannot show "${kind}" on its back`);
  });
}

function outcomeFailure(
  outcome: TPoolOutcome,
  content: TContentCatalogue,
): BackFaceFailureCode | null {
  if (outcome.type !== 'TOKEN') return null;
  const { hexobjectKey, initialState, lifecycle } = outcome;
  if (!content[hexobjectKey]) return null;
  if (!leadsToDelve(hexobjectKey, content)) {
    if (initialState) return 'BACK_STATE_UNSUPPORTED';
    return lifecycle ? 'BACK_LIFECYCLE_UNSUPPORTED' : null;
  }
  if (!initialState) return 'BACK_PROFILE_MISSING';
  const { delveProfileId } = initialState.construction;
  return knownDelveProfile(delveProfileId) ? null : 'BACK_PROFILE_UNKNOWN';
}

function backPoolFailures(pools: TBackPools, content: TContentCatalogue): string[] {
  return Object.entries(pools).flatMap(([poolId, raw]) => {
    const parsed = backPoolSchema.safeParse(raw);
    if (!parsed.success)
      return parsed.error.issues.map(
        ({ path, message }) => `BACK_POOL_INVALID: [${poolId}] ${path.join('.')}: ${message}`,
      );
    return parsed.data.entries.flatMap(({ outcome }, index) => {
      const code = outcomeFailure(outcome, content);
      return code ? [`${code}: [${poolId}] entries.${index}`] : [];
    });
  });
}

export function backFaceFailures(
  content: TContentCatalogue = CONTENT,
  enabled: ReadonlySet<string> = ENABLED_TOKEN_KINDS,
  pools: TBackPools = BACK_POOLS,
): string[] {
  return [
    ...backPoolFailures(pools, content),
    ...Object.values(content).flatMap((front) => frontFailures(front, content, enabled, pools)),
  ];
}
