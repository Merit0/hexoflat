import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { applyInventoryCommand, TOOL_WEAR_RULE } from '../inventory/apply-inventory';
import {
  emptyInventoryState,
  inventoryStateSchema,
  mintItem,
  type InventoryState,
} from '../inventory/inventory-state';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testItemToken } from '../tokens/item-token-test-setup';
import { hexDistance } from '../utils/hex-utils';
import { putTestToken, testGame } from './game-boards-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import { actWorld } from './world-commands';

const HERO = 'wear-hero';

function item(inventory: InventoryState, key: 'axe' | 'pickaxe') {
  const cell = mintItem(inventory, key, 1);
  return { ...cell, token: testItemToken(HERO, cell.id, key)! };
}

function start(
  inventory: InventoryState,
  target: 'tree' | 'rock' | 'health-bottle',
  actionType: EHexActionType,
  toolKey: 'axe' | 'pickaxe' | 'hand',
  itemId = 'foreign-id',
  active = toolKey,
) {
  const world = createServerWorld('camping', 'wear-map', 'wear-seed', HERO, NO_GEAR, testGame());
  const tile = world.map.tiles.find(
    (tile) =>
      tile.terrain === 'ground' &&
      tile.tokenId === null &&
      hexDistance(tile.coordinates, world.heroCoordinates!) === 1,
  )!;
  const at = tile.coordinates;
  putTestToken(world.map, tile, HexObjectFactory.create(fixtureTokenId(target, at), target));
  const client = {
    tool: {
      active,
      dragging: true,
      hover: at,
      itemId,
      durability: { current: 100000, max: 100000 },
    },
  };
  return actWorld(
    { world, inventory, progress: emptyProgressState(HERO), heroId: HERO, now: 1, client },
    { heroId: HERO, coordinates: at, actionType, toolKey, now: 1 },
  );
}

describe('server tool wear', () => {
  it.each([
    ['axe', 'weapon', 'tree', EHexActionType.CUT],
    ['pickaxe', 'weapon', 'rock', EHexActionType.MINE],
    ['pickaxe', 'shield', 'rock', EHexActionType.MINE],
  ] as const)(
    'REQ-TOOL-WEAR-01: %s in the %s hand breaks on the tenth attempt',
    (key, slot, target, action) => {
      let inventory = emptyInventoryState(HERO);
      const tool = item(inventory, key);
      inventory.equip[slot] = tool;
      for (let attempt = 1; attempt <= 10; attempt += 1) {
        const result = start(inventory, target, action, key);
        expect(result.ok).toBe(attempt < 10);
        expect(result.events).toContainEqual({
          type: 'TOOL_WORN',
          payload: { tokenId: tool.token.id, durability: 100 - attempt * 10 },
        });
        expect(result.inventory?.revision).toBe(inventory.revision + 1);
        inventory = inventoryStateSchema.parse(
          JSON.parse(JSON.stringify(result.inventory)),
        ) as InventoryState;
      }

      const broken = start(inventory, target, action, key);
      expect(broken).toMatchObject({
        ok: false,
        code: 'ACTION_REJECTED',
        events: [{ type: 'HEX_ACTION_START_REJECTED', payload: { message: 'Tool is broken!' } }],
      });
      expect(broken.inventory).toBeUndefined();
    },
  );

  it('REQ-TOOL-WEAR-02: axes in the bag and in hand wear independently', () => {
    const inventory = emptyInventoryState(HERO);
    const first = item(inventory, 'axe');
    const second = item(inventory, 'axe');
    inventory.equip.weapon = first;
    inventory.bag[0] = second;
    const cut = start(inventory, 'tree', EHexActionType.CUT, 'axe', second.id);
    if (!cut.ok) throw new Error(cut.code);
    expect(cut.inventory.equip.weapon?.token?.durability).toBe(90);
    expect(cut.inventory.bag[0]?.token?.durability).toBeUndefined();

    const swapped = applyInventoryCommand(cut.inventory, {
      type: 'MOVE_ITEM',
      payload: {
        heroId: HERO,
        revision: cut.inventory.revision,
        from: { container: 'bag', index: 0 },
        to: { container: 'equip', slot: 'weapon' },
        split: false,
      },
    }).inventory!;
    const next = start(swapped, 'tree', EHexActionType.CUT, 'axe', first.id);
    if (!next.ok) throw new Error(next.code);
    expect(next.inventory.equip.weapon?.token).toMatchObject({
      id: second.token.id,
      durability: 90,
    });
    expect(next.inventory.bag[0]?.token).toMatchObject({ id: first.token.id, durability: 90 });
  });

  it('REQ-TOOL-WEAR-03: a tool in the bag cannot be used from a hint', () => {
    const inventory = emptyInventoryState(HERO);
    const axe = item(inventory, 'axe');
    inventory.bag[0] = axe;
    expect(start(inventory, 'tree', EHexActionType.CUT, 'axe', axe.id)).toMatchObject({
      ok: false,
      code: 'ACTION_REJECTED',
      events: [{ type: 'HEX_ACTION_START_REJECTED', payload: { message: 'Need a tool: axe' } }],
    });
    expect(
      start(inventory, 'health-bottle', EHexActionType.TAKE, 'hand', axe.id, 'axe'),
    ).toMatchObject({
      ok: false,
      code: 'ACTION_REJECTED',
      events: [{ type: 'HEX_ACTION_START_REJECTED', payload: { message: 'Need a tool: axe' } }],
    });
  });

  it('REQ-TOOL-WEAR-04: HAND has no wear even after more than ten applications', () => {
    const inventory = emptyInventoryState(HERO);
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const result = start(inventory, 'health-bottle', EHexActionType.TAKE, 'hand');
      if (!result.ok) throw new Error(result.code);
      expect(result.inventory).toEqual(inventory);
      expect(result.events.some(({ type }) => type === 'TOOL_WORN')).toBe(false);
    }
  });
});

describe('server tool wear in both hands and on the table', () => {
  it.each([
    ['weapon', 'shield'],
    ['shield', 'weapon'],
  ] as const)(
    'REQ-TOOL-WEAR-07: a broken axe in the %s hand yields to a whole axe in the %s hand',
    (brokenSlot, wholeSlot) => {
      const inventory = emptyInventoryState(HERO);
      const broken = item(inventory, 'axe');
      const whole = item(inventory, 'axe');
      inventory.equip[brokenSlot] = { ...broken, token: { ...broken.token, durability: 0 } };
      inventory.equip[wholeSlot] = whole;
      const cut = start(inventory, 'tree', EHexActionType.CUT, 'axe', broken.id);
      if (!cut.ok) throw new Error(cut.code);
      expect(cut.inventory.equip[wholeSlot]?.token).toMatchObject({
        id: whole.token.id,
        durability: 90,
      });
      expect(cut.inventory.equip[brokenSlot]?.token).toMatchObject({
        id: broken.token.id,
        durability: 0,
      });
    },
  );

  it('REQ-TOOL-WEAR-07: two broken axes in both hands refuse as a broken tool', () => {
    const inventory = emptyInventoryState(HERO);
    const first = item(inventory, 'axe');
    const second = item(inventory, 'axe');
    inventory.equip.weapon = { ...first, token: { ...first.token, durability: 0 } };
    inventory.equip.shield = { ...second, token: { ...second.token, durability: 0 } };
    expect(start(inventory, 'tree', EHexActionType.CUT, 'axe')).toMatchObject({
      ok: false,
      code: 'ACTION_REJECTED',
      events: [{ type: 'HEX_ACTION_START_REJECTED', payload: { message: 'Tool is broken!' } }],
    });
  });

  it('REQ-TOOL-WEAR-08: the wear rule has a table sentence in English and Ukrainian', () => {
    expect(Object.keys(TOOL_WEAR_RULE.tableRule).sort()).toEqual(['en', 'uk']);
    expect(TOOL_WEAR_RULE.tableRule.en).toMatch(/^[A-Z].+\.$/);
    expect(TOOL_WEAR_RULE.tableRule.uk).toMatch(/^[А-ЯІЇЄҐ].+\.$/);
  });
});
