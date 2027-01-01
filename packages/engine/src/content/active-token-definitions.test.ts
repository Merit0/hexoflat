import { describe, expect, it } from 'vitest';
import { ETokenType } from '../abstraction/hexobject-abstraction';
import type { BoardCell } from '../boards/board-queries';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { resolveActions } from '../game-resolvers/interactions-resolver';
import { applyConsumeItem, applyGrantItem } from '../inventory/apply-stock';
import { fresh, HERO } from '../inventory/inventory-command-test-setup';
import { inventoryItemSchema } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { resolveInventoryView } from '../utils/inventory/traits-resolver';
import { actorMayStandOn } from '../world/actor-stand';
import { hydrateToken } from '../world/hydrate-token';
import { canPlaceToken, tokenCellsOf } from '../world/token-cells';
import { savedTokenOf, savedTokenSchema } from '../world/token-state';
import { getPrototype } from './content-accessors';
import { CONTENT } from './content-map';
import { ContentDefinitionSchema } from './content-schema';
import { HARVESTED_ITEM_CONTENT } from './harvested-items.content';
import { LOOT_CONTENT } from './loot.content';
import { lightNameOf } from './token-type-rules';
import { tokenTypeFailures } from './validate-token-types';

const { COINS, HERO_PORTAL, HERO_PORTAL_ENDPOINT, WOODEN_LOG, STONE, DIAMOND, HAND } =
  HEXOBJECT_KEYS;

const ACTIVE_LOOT = {
  [COINS]: LOOT_CONTENT[COINS],
  [HERO_PORTAL]: LOOT_CONTENT[HERO_PORTAL],
  [WOODEN_LOG]: HARVESTED_ITEM_CONTENT[WOODEN_LOG],
  [STONE]: HARVESTED_ITEM_CONTENT[STONE],
  [DIAMOND]: HARVESTED_ITEM_CONTENT[DIAMOND],
};
const ACTIVE_LOOT_KEYS = Object.keys(ACTIVE_LOOT) as (keyof typeof ACTIVE_LOOT)[];

const issuesOf = (entry: unknown) =>
  ContentDefinitionSchema.safeParse(entry).error?.issues.map(({ message }) => message) ?? [];
const tokenOf = (key: THexobjectKey) => HexObjectFactory.create('play:t1', key);

const cell = (overrides: Partial<BoardCell> = {}): BoardCell => ({
  coordinates: { columnIndex: 2, rowIndex: 2 },
  cellType: 'ground',
  ...overrides,
});
const EMPTY = tokenCellsOf([cell()], () => []);

describe('the active loot definitions declare no copies', () => {
  it.each(ACTIVE_LOOT_KEYS)('REQ-TM-019 REQ-TM-020 REQ-TM-031 %s has no derived field', (key) => {
    const { loot } = ACTIVE_LOOT[key];

    expect(issuesOf(ACTIVE_LOOT[key])).toEqual([]);
    for (const copy of ['name', 'amount']) expect(loot).not.toHaveProperty(copy);
    expect(loot.traits).not.toHaveProperty('stackKey');
    expect(getPrototype(key)).toHaveProperty('loot', loot);
  });

  it.each(ACTIVE_LOOT_KEYS)('REQ-TM-021 %s refuses the stack key of another kind', (key) => {
    const entry = ACTIVE_LOOT[key];
    const named = (stackKey: string) => ({
      ...entry,
      loot: { ...entry.loot, traits: { ...entry.loot.traits, stackKey } },
    });

    expect(issuesOf(named('delve-key'))).toEqual(['STACK_KEY_MISMATCH']);
    expect(issuesOf(named(key))).toEqual([]);
  });
});

describe('the quantity of an item', () => {
  it.each(ACTIVE_LOOT_KEYS)('REQ-TM-022 %s is one piece for each reader', (key) => {
    expect(resolveInventoryView(key)).toMatchObject({ defaultAmount: 1, stackKey: key });
    expect(resolveActions(HAND, tokenOf(key)).map(({ actioType }) => actioType)).toContain('TAKE');
  });

  it('REQ-TM-023 the explicit quantities stay', () => {
    expect(resolveInventoryView(HEXOBJECT_KEYS.ENERGY_BOTTLE).defaultAmount).toBe(10);
    expect(resolveInventoryView(HEXOBJECT_KEYS.MANA_BOTTLE).defaultAmount).toBe(10);
  });
});

describe('an item without a boss flag', () => {
  it('REQ-TM-024 has the light of an explicit false, and true keeps its own light', () => {
    for (const kind of Object.values(ETokenType)) {
      expect(lightNameOf({ kind })).toBe(lightNameOf({ kind, boss: false }));
    }
    expect(lightNameOf({ kind: ETokenType.IDOL, boss: true })).toBe('idol-boss');
  });

  it('REQ-TM-024 the definition stays valid without the flag and with true', () => {
    const scroll = ACTIVE_LOOT[HERO_PORTAL];
    const unique = { ...scroll.loot, tokenType: { kind: ETokenType.SPARK, boss: true } };

    expect(issuesOf(scroll)).toEqual([]);
    expect(ContentDefinitionSchema.parse({ ...scroll, loot: unique })).toHaveProperty(
      'loot.tokenType',
      { kind: ETokenType.SPARK, boss: true },
    );
  });
});

describe('the physical rules', () => {
  it.each(ACTIVE_LOOT_KEYS)('REQ-TM-025 %s blocks and lies only on a passable cell', (key) => {
    expect(actorMayStandOn(tokenOf(key), 'PLAYER')).toBe(false);
    expect(canPlaceToken(cell(), key, EMPTY)).toBe(true);
    expect(canPlaceToken(cell({ cellType: 'water' }), key, EMPTY)).toBe(false);
  });

  it('REQ-TM-026 the portal endpoint needs a passable cell without an exit', () => {
    const allowed = (overrides: Partial<BoardCell>) =>
      canPlaceToken(cell(overrides), HERO_PORTAL_ENDPOINT, EMPTY);

    expect(allowed({})).toBe(true);
    expect(allowed({ cellType: 'water' })).toBe(false);
    expect(allowed({ mapConnector: 'N' })).toBe(false);
  });
});

describe('the inventory and the saves', () => {
  const roomy = () => ({ ...fresh(), capacityKg: 100_000 });

  it.each([
    [COINS, 120, [120]],
    [HERO_PORTAL, 120, [50, 50, 20]],
    [WOODEN_LOG, 120, [120]],
    [STONE, 120, [120]],
    [DIAMOND, 120, [120]],
  ] as const)('REQ-TM-027 %s: %i pieces make the stacks %j', (key, amount, stacks) => {
    const state = roomy();
    const payload = { heroId: HERO, revision: state.revision, key, amount };
    const granted = applyGrantItem(state, {
      type: 'GRANT_ITEM',
      payload: { ...payload, source: 'dev' },
    }).inventory!;
    const cells = granted.bag.filter((item) => item !== null);

    expect(cells.map((item) => [item.key, item.stackKey, item.amount])).toEqual(
      stacks.map((size) => [key, key, size]),
    );

    const spent = applyConsumeItem(granted, {
      type: 'CONSUME_ITEM',
      payload: { ...payload, revision: granted.revision },
    });
    expect(spent.inventory!.bag.every((item) => item === null)).toBe(true);
  });

  it.each(ACTIVE_LOOT_KEYS)('REQ-TM-028 REQ-TM-030 a placed %s survives a save', (key) => {
    const token = tokenOf(key);
    const saved = JSON.parse(JSON.stringify(savedTokenOf(token))) as object;
    const earlier = {
      ...saved,
      loot: { name: 'Earlier', amount: 1, traits: { stackKey: key, weightKG: 1 } },
    };

    expect(hydrateToken(savedTokenSchema.parse(saved))).toEqual(token);
    expect(hydrateToken(savedTokenSchema.parse(earlier))).toEqual(token);
  });

  it('REQ-TM-030 a stored cell with its stack key still loads', () => {
    const stored = { id: 'h1:0', key: STONE, type: 'loot', stackKey: STONE, amount: 3 };

    expect(inventoryItemSchema.parse(stored)).toEqual(stored);
  });

  it('REQ-TM-028 REQ-TM-029 the whole catalogue passes the start checks', () => {
    expect(tokenTypeFailures(CONTENT)).toEqual([]);
  });
});
