import { ETokenType } from '../abstraction/hexobject-abstraction';
import { gameTokenFactory, tokenSourceIdOf } from './game-tokens';
import type { ItemToken } from './token-schema';

export function testItemToken(heroId: string, slot: string, type: string): ItemToken | null {
  const result = gameTokenFactory().createBase({
    seed: `test-item-seed/${heroId}`,
    sourceId: tokenSourceIdOf('test', heroId, slot),
    n: 0,
    tokenType: ETokenType.IDOL,
    mapTier: 1,
    type,
  });
  return result.ok ? result.value : null;
}
