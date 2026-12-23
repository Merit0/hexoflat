import { ITEM_TYPES } from '../content/item-types.content';
import { dimensionOfTokenType } from '../dimensions/dimensions';
import { createTokenFactory } from './factory/create-token-factory';
import type { TokenFactory } from './factory/token-factory';
export { tokenSourceIdOf } from './source-id';
import type { DropContext } from './drop-context';
import type { ItemToken } from './token-schema';

export interface TokenSource {
  seed: string;
  sourceId: string;
  dropContext: DropContext;
  factory?: TokenFactory;
}

const TOKEN_TYPES: ReadonlySet<string> = new Set(ITEM_TYPES.map((type) => type.key));

let factory: TokenFactory | null = null;

export function gameTokenFactory(): TokenFactory {
  factory ??= createTokenFactory();
  return factory;
}

export function isTokenType(key: string): boolean {
  return TOKEN_TYPES.has(key);
}

export function mintBaseToken(
  tokenSource: TokenSource,
  type: string,
  n: number,
  baseKey?: string,
): ItemToken {
  const result = (tokenSource.factory ?? gameTokenFactory()).createBase({
    seed: tokenSource.seed,
    sourceId: tokenSource.sourceId,
    n,
    tokenType: tokenSource.dropContext.tokenType,
    mapTier: tokenSource.dropContext.mapTier,
    type,
    baseKey,
  });
  if (!result.ok) throw new Error(`TOKEN_REFUSED:${result.refusal.code}:${result.refusal.message}`);
  return result.value;
}

export function mintUniqueToken(tokenSource: TokenSource, uniqueKey: string, n: number): ItemToken {
  const result = (tokenSource.factory ?? gameTokenFactory()).createUnique(uniqueKey, {
    seed: tokenSource.seed,
    sourceId: tokenSource.sourceId,
    n,
    mapTier: tokenSource.dropContext.mapTier,
    dimension: dimensionOfTokenType(tokenSource.dropContext.tokenType),
  });
  if (!result.ok) throw new Error(`TOKEN_REFUSED:${result.refusal.code}:${result.refusal.message}`);
  return result.value;
}
