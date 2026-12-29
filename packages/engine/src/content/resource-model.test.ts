import { describe, expect, it } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { mintItem, emptyInventoryState } from '../inventory/inventory-state';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { testItemToken } from '../tokens/item-token-test-setup';
import { itemTokenSchema } from '../tokens/token-schema';
import { resolveItemTooltip } from '../utils/inventory/item-tooltip';
import { FREE, idsAt, put, silesia } from '../world/drawn-token-test-setup';
import { storedBoardOf } from '../world/saved-board-test-setup';
import { savedTokenOf, savedTokenSchema } from '../world/token-state';
import { getMeta, getPrototype } from './content-accessors';
import { CONTENT } from './content-map';

const LEGACY_RESOURCE = /"(amount|maxAmount|isAvailable|regrowMs|regrowAt|yields|resource)":/;
const LEGACY_TOOL = /durab|wear/i;
const RESOURCES = Object.values(CONTENT)
  .filter(({ groupType }) => groupType === EHexobjectGroup.RESOURCE)
  .map(({ hexobjectKey }) => hexobjectKey);
const TOOLS = Object.values(CONTENT)
  .filter(({ groupType }) => groupType === EHexobjectGroup.TOOL)
  .map(({ hexobjectKey }) => hexobjectKey);

const saved = (kind: THexobjectKey) => savedTokenOf(HexObjectFactory.create('play:t1', kind));

describe('REQ-RT-038 REQ-RT-039 a resource is only its physical token', () => {
  it('REQ-RT-038 the resource group keeps its members', () => {
    expect(RESOURCES.sort()).toEqual(['mountain', 'rock', 'tree']);
  });

  it.each(RESOURCES)('REQ-RT-038 REQ-RT-039 a new %s has no legacy resource state', (kind) => {
    const token = HexObjectFactory.create('play:t1', kind);

    expect(token.groupType).toBe(EHexobjectGroup.RESOURCE);
    for (const value of [CONTENT[kind], getPrototype(kind), getMeta(kind), token, saved(kind)])
      expect(JSON.stringify(value)).not.toMatch(LEGACY_RESOURCE);
  });

  it('REQ-RT-038 REQ-RT-039 five rocks are five tokens without a second counter', () => {
    const world = silesia();
    put(world, FREE, 'rock', 5);

    expect(new Set(idsAt(world, FREE)).size).toBe(5);
    const { stacks } = storedBoardOf(world);
    expect(stacks.flatMap(({ tokens }) => tokens)).toHaveLength(6);
    expect(JSON.stringify(stacks)).not.toMatch(LEGACY_RESOURCE);
  });

  it.each([{ amount: 1 }, { isAvailable: false }, { regrowAt: null }, { regrowMs: 7 }, {}])(
    'REQ-RT-039 an old save with resource %j is refused, not stripped',
    (resource) => {
      expect(savedTokenSchema.safeParse({ ...saved('rock'), resource }).success).toBe(false);
    },
  );
});

describe('REQ-RT-040 REQ-RT-046 a tool has no durability', () => {
  it.each(TOOLS)(
    'REQ-RT-040 a new %s has no wear in content, on the board or in a save',
    (kind) => {
      const token = HexObjectFactory.create('play:t1', kind);
      for (const value of [CONTENT[kind], token, saved(kind), resolveItemTooltip(kind)])
        expect(JSON.stringify(value)).not.toMatch(LEGACY_TOOL);
    },
  );

  it.each(['axe', 'pickaxe'] as const)('REQ-RT-040 a new %s item has no wear', (key) => {
    const item = mintItem(emptyInventoryState('hero-1'), key, 1);
    const token = testItemToken('hero-1', item.id, key)!;

    expect(JSON.stringify([item, token])).not.toMatch(LEGACY_TOOL);
    expect(itemTokenSchema.safeParse(token).success).toBe(true);
    expect(itemTokenSchema.safeParse({ ...token, durability: 5 }).success).toBe(false);
  });

  it('REQ-RT-040 a saved tool token with durability is refused, not stripped', () => {
    const worn = { ...saved('axe'), tool: { durability: 5 } };
    expect(savedTokenSchema.safeParse(worn).success).toBe(false);
  });

  it('REQ-RT-045 the durability of the sword and the shield stays', () => {
    expect(resolveItemTooltip('sword').footer.durabilityMax).toBe(100);
    expect(resolveItemTooltip('shield').footer.durabilityMax).toBe(120);
  });
});
