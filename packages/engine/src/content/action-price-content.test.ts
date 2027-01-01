import { describe, expect, it } from 'vitest';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { actionWillCost } from '../knowledge/will';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { usePriceOf } from './content-accessors';
import { CONTENT } from './content-map';
import { ContentDefinitionSchema, type TContentEntry } from './content-schema';
import { LOOT_CONTENT } from './loot.content';
import { tokenTypeFailures } from './validate-token-types';

const { HERO_PORTAL, HEALTH_BOTTLE, ENERGY_BOTTLE, MANA_BOTTLE } = HEXOBJECT_KEYS;
const SCROLL = LOOT_CONTENT[HERO_PORTAL];
const KEYS = Object.keys(CONTENT) as THexobjectKey[];

const issuesOf = (entry: unknown) =>
  ContentDefinitionSchema.safeParse(entry).error?.issues.map(({ path, message }) => [
    path.join('.'),
    message,
  ]) ?? [];
const pathsOf = (entry: unknown) => issuesOf(entry).map(([path]) => path);
const priced = (action: string, willCost: number) => ({
  ...SCROLL,
  actions: { [action]: { label: 'Act', willCost } },
});
const withPrices = (use: object | undefined, usePrice?: number) => ({
  ...SCROLL,
  actions: use && { USE: { label: 'Use', ...use } },
  loot: { ...SCROLL.loot, usePrice },
});

describe('the definition of the Teleport Scroll', () => {
  it('REQ-TM-032 declares its price only in the USE action', () => {
    expect(SCROLL.actions).toEqual({ USE: { label: 'Use', willCost: 10 } });
    expect(SCROLL.loot).not.toHaveProperty('usePrice');
    expect(issuesOf(SCROLL)).toEqual([]);
  });
});

describe('the limits of an action price', () => {
  it('REQ-TM-040 USE accepts 0 to 10', () => {
    for (const price of [0, 5, 10]) expect(pathsOf(priced('USE', price))).toEqual([]);
    for (const price of [-1, 11, 1.5])
      expect(pathsOf(priced('USE', price))).toEqual(['actions.USE.willCost']);
  });

  it.each(Object.values(EHexActionType).filter((action) => action !== EHexActionType.USE))(
    'REQ-TM-040 %s accepts 0 to 5',
    (action) => {
      for (const price of [0, 5]) expect(pathsOf(priced(action, price))).toEqual([]);
      for (const price of [-1, 6, 10, 1.5])
        expect(pathsOf(priced(action, price))).toEqual([`actions.${action}.willCost`]);
    },
  );

  it('REQ-TM-040 no other action costs more than 5', () => {
    const above = KEYS.flatMap((key) =>
      Object.entries(CONTENT[key].actions ?? {})
        .filter(([, { willCost = 0 }]) => willCost > 5)
        .map(([action]) => [key, action]),
    );

    expect(above).toEqual([[HERO_PORTAL, 'USE']]);
  });
});

describe('the two forms of a USE price', () => {
  it('REQ-TM-041 the disabled potions keep their definitions', () => {
    const prices = [HEALTH_BOTTLE, ENERGY_BOTTLE, MANA_BOTTLE].map((key) => [
      LOOT_CONTENT[key],
      usePriceOf(key),
    ]);

    for (const [entry] of prices) expect(issuesOf(entry)).toEqual([]);
    expect(prices.map(([, price]) => price)).toEqual([3, null, null]);
    expect(LOOT_CONTENT[HEALTH_BOTTLE].loot.usePrice).toBe(3);
  });

  it.each([
    ['another action price', { willCost: 9 }],
    ['an action without a price', {}],
    ['a free action', { willCost: 0 }],
  ])('REQ-TM-042 loot.usePrice with %s is refused', (_, use) => {
    expect(issuesOf(withPrices(use, 10))).toEqual([['loot.usePrice', 'USE_PRICE_MISMATCH']]);
  });

  it('REQ-TM-042 one price, or two equal prices, is accepted', () => {
    expect(issuesOf(withPrices({ willCost: 10 }))).toEqual([]);
    expect(issuesOf(withPrices({ willCost: 10 }, 10))).toEqual([]);
    expect(issuesOf(withPrices(undefined, 10))).toEqual([]);
  });

  it('REQ-TM-042 the start of the engine reports the conflict', () => {
    const wrong = withPrices({ willCost: 9 }, 10) as TContentEntry;
    const failures = tokenTypeFailures({ ...CONTENT, [HERO_PORTAL]: wrong });

    expect(failures.map(({ code, key }) => [code, key])).toEqual([['TOKEN_SCHEMA', HERO_PORTAL]]);
  });

  it('REQ-TM-042 both readers agree on each kind with a USE action', () => {
    for (const key of KEYS.filter((kind) => CONTENT[kind].actions?.[EHexActionType.USE])) {
      const token = HexObjectFactory.create('play:t1', key);
      expect([key, usePriceOf(key) ?? 0]).toEqual([key, actionWillCost(token, EHexActionType.USE)]);
    }
  });
});
