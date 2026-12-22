import { describe, expect, it } from 'vitest';
import { readAggregate } from '../aggregates/registry';
import { emptyProgressState } from '../aggregates/progress-state';
import { ETokenType } from '../abstraction/hexobject-abstraction';
import { sampleToken } from '../tokens/token-test-setup';
import { startQuest } from '../quests/seeker-test-setup';
import { parseQuestRun } from '../quests/quest-state';
import { projectQuestForClient } from '../quests/projection';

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
    const loaded = readAggregate('progress', 19, raw);
    expect(loaded).toEqual(raw);
    expect(loaded.traders.ilva?.goods[0]?.token).toEqual(token);
    expect(loaded.traders.ilva?.buyback[0]).toMatchObject({ unitPrice: 49, token });
    expect(loaded.listings[0]).toMatchObject({ unitPrice: 73, token });
    expect(readAggregate('progress', 19, loaded)).toEqual(loaded);
    expect(raw).toEqual(before);
  });

  it('REQ-SAVE-17 round trips current quest loot and keeps unopened chest data private', () => {
    const run = startQuest('seeker-1', 'private-quest-seed').run;
    const token = sampleToken({ tokenType: ETokenType.SPARK, mapTier: 3 });
    const raw = {
      ...run,
      dropContext: { tokenType: 'idol', mapTier: 3 },
      field: {
        origin: 'silesia',
        mapTier: 3,
        background: 'b',
        exit: run.start,
        tiles: [{ hex: run.start }],
      },
      collect: { hero: run.start, seen: [] },
    };
    const loaded = parseQuestRun(raw);
    expect(loaded.dropContext).toEqual({ tokenType: 'idol', mapTier: 3 });
    expect(loaded).toEqual(raw);
    expect(parseQuestRun(JSON.parse(JSON.stringify(loaded)))).toEqual(loaded);
    const ground = [{ hex: run.start, itemKey: 'sword', amount: 1, token }];
    const view = projectQuestForClient(loaded, undefined, ground);
    expect(view.dimension).toBe('earth');
    expect(view.collect!.ground[0].token).toEqual(token);
    expect(view.collect!.ground[0].token).not.toBe(token);
    const projected = JSON.stringify(projectQuestForClient(loaded));
    expect(projected).not.toContain('private-quest-seed');
    expect(projected).not.toContain('chestLootTableId');
    expect(projected).not.toContain('tokenSecret');
  });
});
