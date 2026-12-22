import { tokenSourceIdOf, type TokenSource } from '../tokens/game-tokens';
import type { InventoryState } from './inventory-state';
import type { TokenSupply } from './apply-stock';

export function stockTokenSupply(
  inventory: InventoryState | undefined,
  source: TokenSource | undefined,
): TokenSupply | undefined {
  if (!inventory || !source) return undefined;
  return {
    tokenSource: {
      seed: source.seed,
      sourceId: tokenSourceIdOf(
        'grant',
        source.sourceId,
        inventory.heroId,
        String(inventory.idSeq),
      ),
      dropContext: source.dropContext,
    },
  };
}
