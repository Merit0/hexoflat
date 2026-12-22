import { describe, expect, it } from 'vitest';
import { readAggregate } from '../aggregates/registry';
import { emptyProgressState } from '../aggregates/progress-state';
import { ETokenType } from '../abstraction/hexobject-abstraction';
import { sampleToken } from '../tokens/token-test-setup';

describe('D5 stored dimension characterization', () => {
  it('REQ-SAVE-15 round trips current stock, buyback and listings with their rolled prices', () => {
    const token = sampleToken({
      tokenType: ETokenType.GLOOM,
      mapTier: 4,
      generatorVersion: 4,
    });
    const progress = emptyProgressState('hero');
    const good = { key: 'sword', amount: 1, token };
    const raw = {
      ...progress,
      traders: {
        ilva: {
          serial: 8,
          trip: 2,
          paidRefreshes: 1,
          goods: [good],
          buyback: [{ ...good, unitPrice: 49 }],
        },
      },
      listings: [{ ...good, unitPrice: 73 }, ...progress.listings.slice(1)],
    };
    const before = structuredClone(raw);
    const loaded = readAggregate('progress', 20, raw);
    expect(loaded).toEqual(raw);
    expect(loaded.traders.ilva?.goods[0]?.token).toEqual(token);
    expect(loaded.traders.ilva?.buyback[0]).toMatchObject({ unitPrice: 49, token });
    expect(loaded.listings[0]).toMatchObject({ unitPrice: 73, token });
    expect(readAggregate('progress', 20, loaded)).toEqual(loaded);
    expect(raw).toEqual(before);
  });
});
