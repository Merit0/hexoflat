import { describe, expect, it } from 'vitest';
import { DEFAULT_DROP_CONTEXT } from '../tokens/drop-context';
import { ETokenType } from '../abstraction/hexobject-abstraction';
import { EDimension } from '../dimensions/dimensions';
import { questDimension } from './quest-definition';
import { generateQuestOffers } from './quest-generator';
import { questOfferSchema, type QuestOffer } from './quest-offer';

const HERO = 'hero';
const CAVE = { tokenType: ETokenType.GLOOM, mapTier: 3 } as const;

function offersOf(rngSeed: string): QuestOffer[] {
  return generateQuestOffers({
    heroId: HERO,
    rngSeed,
    dayId: 1,
    issuedToday: 0,
    count: 7,
    log: { active: [], done: {} },
    locationDropContexts: {
      camping: DEFAULT_DROP_CONTEXT,
      silesia: DEFAULT_DROP_CONTEXT,
      'silesia-north': DEFAULT_DROP_CONTEXT,
      cave: CAVE,
    },
  });
}

function preDa5a2(offer: QuestOffer, name: 'tokenType' | 'realm' = 'tokenType') {
  const { rewardDropContext, ...definition } = offer.definition;
  const dimension = questDimension(offer.definition);
  const tokenType = dimension === EDimension.EARTH ? ETokenType.IDOL : ETokenType.GLOOM;
  return {
    ...offer,
    definition: {
      ...definition,
      dimension,
      ...(rewardDropContext
        ? { rewardDropContext: { [name]: tokenType, ...rewardDropContext } }
        : {}),
    },
  };
}

describe('current and retired saved quest offers', () => {
  const offers = offersOf('da5a2-offers');

  it('writes new offers without a dimension and with only a tier', () => {
    expect(offers).toHaveLength(7);
    const contexts = offers.flatMap(({ definition }) => definition.rewardDropContext ?? []);
    expect(contexts.length).toBeGreaterThan(0);
    for (const context of contexts) expect(Object.keys(context)).toEqual(['mapTier']);
    expect(contexts).toContainEqual({ mapTier: 3 });
    for (const { definition } of offers) expect(definition).not.toHaveProperty('dimension');
  });

  it.each(['tokenType', 'realm'] as const)(
    'refuses definition.dimension and rewardDropContext.%s',
    (name) => {
      for (const offer of offers) {
        const old = preDa5a2(offer, name);
        const before = structuredClone(old);
        expect(questOfferSchema.safeParse(old).success).toBe(false);
        expect(old).toEqual(before);
      }
    },
  );

  it('still refuses any other unknown field', () => {
    const old = offers[0];
    expect(questOfferSchema.safeParse({ ...old, extra: 1 }).success).toBe(false);
    expect(
      questOfferSchema.safeParse({ ...old, definition: { ...old.definition, extra: 1 } }).success,
    ).toBe(false);
    expect(questOfferSchema.safeParse({ ...old, definition: null }).success).toBe(false);
  });
});
