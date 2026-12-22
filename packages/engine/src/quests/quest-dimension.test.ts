import { savedBoardOf } from '../world/saved-board-test-setup';
import { describe, expect, it } from 'vitest';
import { EDimension } from '../dimensions/dimensions';
import { LOCATION_DIMENSIONS } from '../registry/location-key';
import { ALL_QUESTS } from './all-quests';
import { QuestDefinitionSchema, questDimension } from './quest-definition';
import { applyQuestEvents, planClaim } from './quest-log';
import { event, inventoryWith, progressWith, AT_BOARD } from './quest-test-setup';
import { createServerWorld } from '../world/hero-presence-test-setup';
import { installQuestEntrances } from './world-entrances';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { testGame } from '../world/game-boards-test-setup';

describe('quest execution dimensions', () => {
  it('requires one dimension and existing execution locations on every quest', () => {
    for (const quest of Object.values(ALL_QUESTS)) {
      expect(QuestDefinitionSchema.safeParse(quest).success).toBe(true);
      expect(quest.locations.length).toBeGreaterThan(0);
      for (const location of quest.locations)
        expect(LOCATION_DIMENSIONS[location]).toBe(questDimension(quest));
      expect(QuestDefinitionSchema.safeParse({ ...quest, locations: [] }).success).toBe(false);
      expect(
        QuestDefinitionSchema.safeParse({ ...quest, locations: ['silesia', 'cave'] }).success,
      ).toBe(false);
    }
    expect(ALL_QUESTS['bone-hunter'].locations).toEqual(['cave']);
    expect(questDimension(ALL_QUESTS['bone-hunter'])).toBe(EDimension.UNDERWORLD);
  });

  it('counts gathering where it happened, independently of the resource owner', () => {
    const progress = progressWith(50);
    progress.quests.active = [{ questId: 'stonebreaker', progress: 0, state: 'active' }];
    const mine = { action: 'MINE', hexobjectKey: 'rock', amount: 10 };
    const foreign = event('RESOURCE_GATHERED', { ...mine, dimension: EDimension.UNDERWORLD });
    expect(applyQuestEvents(progress, [foreign], ALL_QUESTS).progress).toBe(progress);
    expect(
      applyQuestEvents(progress, [{ type: 'RESOURCE_GATHERED', payload: mine }], ALL_QUESTS)
        .progress,
    ).toBe(progress);
    const local = applyQuestEvents(progress, [event('RESOURCE_GATHERED', mine)], ALL_QUESTS);
    expect(local.progress.quests.active[0].progress).toBe(1);
  });

  it('only Underworld kills advance the dungeon quest', () => {
    const progress = progressWith(50);
    progress.quests.active = [{ questId: 'bone-hunter', progress: 0, state: 'active' }];
    const victory = { outcome: 'victory', kills: 3 };
    expect(applyQuestEvents(progress, [event('BATTLE_CLOSED', victory)], ALL_QUESTS).progress).toBe(
      progress,
    );
    const result = applyQuestEvents(
      progress,
      [
        event('BATTLE_CLOSED', {
          ...victory,
          dimension: EDimension.UNDERWORLD,
        }),
      ],
      ALL_QUESTS,
    );
    expect(result.progress.quests.active[0]).toMatchObject({ progress: 3, state: 'ready' });
  });

  it('claims the dungeon shield from the Underworld base pool at the Earth board', () => {
    const progress = progressWith(50);
    progress.quests.active = [{ questId: 'bone-hunter', progress: 3, state: 'ready' }];
    const result = planClaim(progress, inventoryWith({}), 'bone-hunter', AT_BOARD);
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(result.inventory?.bag.find((item) => item?.key === 'shield')?.token).toMatchObject({
        dimension: EDimension.UNDERWORLD,
        tokenType: 'gloom',
        baseKey: 'underworld-shield',
      });
  });

  it('rejects placing an Earth quest entrance in the dungeon before changing the world', () => {
    const world = createServerWorld('cave', 'cave-quest', 'scope', 'hero', NO_GEAR, testGame());
    const progress = progressWith(50);
    progress.quests.active = [{ questId: 'seeker-1', progress: 0, state: 'active' }];
    const quest = {
      ...ALL_QUESTS['seeker-1'],
      mapObjectPlacement: {
        ...ALL_QUESTS['seeker-1'].mapObjectPlacement!,
        targetMap: 'cave' as const,
      },
    };
    const before = savedBoardOf(world);
    expect(() => installQuestEntrances(world, progress, { 'seeker-1': quest })).toThrow(
      /placement/,
    );
    expect(savedBoardOf(world)).toEqual(before);
  });
});
