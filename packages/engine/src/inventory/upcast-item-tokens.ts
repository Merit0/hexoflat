import { ETokenType } from '../abstraction/hexobject-abstraction';
import { gameTokenFactory, tokenSourceIdOf } from '../tokens/game-tokens';
import type { ItemToken } from '../tokens/token-schema';

const UPCAST_MAP_TIER = 1;

function upcastSourceId(heroId: string, slot: string): string {
  return tokenSourceIdOf('upcast', heroId, slot);
}

function upcastSeed(heroId: string): string {
  return `upcast-seed/${heroId}`;
}

export function upcastToken(heroId: string, slot: string, type: string): ItemToken | null {
  const result = gameTokenFactory().createBase({
    seed: upcastSeed(heroId),
    sourceId: upcastSourceId(heroId, slot),
    n: 0,
    tokenType: ETokenType.IDOL,
    mapTier: UPCAST_MAP_TIER,
    type,
  });
  return result.ok ? result.value : null;
}
