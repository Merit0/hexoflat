import { describe, expect, it } from 'vitest';
import { readAggregate } from '../aggregates/registry';
import { emptyProgressState } from '../aggregates/progress-state';
import { ETokenType } from '../abstraction/hexobject-abstraction';
import { sampleToken } from '../tokens/token-test-setup';
import { deserializeWorld, serializeWorld } from '../world/server-world';
import { createServerWorld } from '../world/hero-presence-test-setup';
import { projectWorldForClient } from '../world/client-projection';
import { startQuest } from '../quests/seeker-test-setup';
import { parseQuestRun } from '../quests/quest-state';
import { projectQuestForClient } from '../quests/projection';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from '../world/game-boards-test-setup';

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
    const loaded = readAggregate('progress', 17, raw);
    expect(loaded).toEqual(raw);
    expect(loaded.traders.ilva?.goods[0]?.token).toEqual(token);
    expect(loaded.traders.ilva?.buyback[0]).toMatchObject({ unitPrice: 49, token });
    expect(loaded.listings[0]).toMatchObject({ unitPrice: 73, token });
    expect(readAggregate('progress', 17, loaded)).toEqual(loaded);
    expect(raw).toEqual(before);
  });

  it('REQ-SAVE-16 reads the current client map while keeping chest contents and raw seeds private', () => {
    const world = createServerWorld(
      'cave',
      'legacy-cave',
      'legacy-seed',
      'hero',
      NO_GEAR,
      testGame(),
    );
    const saved = serializeWorld(world);
    const chest = saved.map.tiles.find((tile) => tile.hexobject?.container)!;
    expect(chest).toBeDefined();
    chest.hexobject!.container = { ...chest.hexobject!.container!, contents: null };
    const loaded = deserializeWorld(structuredClone(saved), 0, testGame());
    const roundTrip = serializeWorld(loaded);
    expect(
      roundTrip.map.tiles.find((tile) => tile.hexobject?.container)?.hexobject?.container?.contents,
    ).toBeNull();
    expect(roundTrip.dropContext).toEqual({ tokenType: 'gloom', mapTier: 1 });
    const publicWorld = projectWorldForClient(roundTrip, 'PLAYER');
    expect(publicWorld.map.tiles.every((tile) => !tile.hexobject?.container)).toBe(true);
    expect(JSON.stringify(publicWorld)).not.toContain(world.worldSeed);
    expect(publicWorld).not.toHaveProperty('nextTokenSerial');
    expect(publicWorld).not.toHaveProperty('boardGeneration');
    const client = deserializeWorld(JSON.parse(JSON.stringify(publicWorld)), 0, testGame());
    expect(client.map.toJSON()).toEqual(publicWorld.map);
    expect(client.worldSeed).toBe(publicWorld.worldSeed);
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
      collect: {
        hero: run.start,
        ground: [{ hex: run.start, itemKey: 'sword', amount: 1, token }],
        seen: [],
      },
    };
    const loaded = parseQuestRun(raw);
    expect(loaded.dropContext).toEqual({ tokenType: 'idol', mapTier: 3 });
    expect(loaded.collect!.ground[0].token).toEqual(token);
    expect(loaded).toEqual(raw);
    expect(parseQuestRun(JSON.parse(JSON.stringify(loaded)))).toEqual(loaded);
    const view = projectQuestForClient(loaded);
    expect(view.dimension).toBe('earth');
    expect(view.collect!.ground[0].token).toEqual(loaded.collect!.ground[0].token);
    expect(view.collect!.ground[0].token).not.toBe(loaded.collect!.ground[0].token);
    const projected = JSON.stringify(projectQuestForClient(loaded));
    expect(projected).not.toContain('private-quest-seed');
    expect(projected).not.toContain('chestLootTableId');
    expect(projected).not.toContain('tokenSecret');
  });
});
