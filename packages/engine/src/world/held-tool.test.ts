import { heroCellOf } from './hero-presence';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState, mintItem, type InventoryState } from '../inventory/inventory-state';
import { fixtureTokenId } from './token-ids-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { testItemToken } from '../tokens/item-token-test-setup';
import { hexDistance } from '../utils/hex-utils';
import { putTestToken, testGame } from './game-boards-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import { actWorld } from './world-commands';
import { tokenIdOn } from './token-commands';

const HERO = 'held-hero';

function item(inventory: InventoryState, key: 'axe' | 'pickaxe') {
  const cell = mintItem(inventory, key, 1);
  return { ...cell, token: testItemToken(HERO, cell.id, key)! };
}

function start(
  inventory: InventoryState,
  target: 'tree' | 'boulder' | 'health-bottle',
  actionType: EHexActionType,
  toolKey: 'axe' | 'pickaxe' | 'hand',
  itemId?: string,
  active = toolKey,
) {
  const world = createServerWorld('camping', 'held-map', 'held-seed', HERO, NO_GEAR, testGame());
  const tile = world.map.cells.find(
    (tile) =>
      tile.cellType === 'ground' &&
      tokenIdOn(world.map, tile) === null &&
      hexDistance(tile.coordinates, heroCellOf(world)!) === 1,
  )!;
  const at = tile.coordinates;
  putTestToken(world.map, tile, HexObjectFactory.create(fixtureTokenId(target, at), target));
  const client = {
    tool: {
      active,
      dragging: true,
      hover: at,
      itemId,
    },
  };
  return actWorld(
    { world, inventory, progress: emptyProgressState(HERO), heroId: HERO, now: 1, client },
    { heroId: HERO, coordinates: at, actionType, toolKey, now: 1 },
  );
}

describe('the held tool of a world action', () => {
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
    inventory.equip.weapon = item(inventory, 'axe');
    expect(start(inventory, 'tree', EHexActionType.CUT, 'axe', axe.id)).toMatchObject({
      ok: false,
      code: 'ACTION_REJECTED',
      events: [{ type: 'HEX_ACTION_START_REJECTED', payload: { message: 'Need a tool: axe' } }],
    });
  });

  it.each([
    { target: 'tree', action: EHexActionType.CUT, key: 'axe' },
    { target: 'boulder', action: EHexActionType.MINE, key: 'pickaxe' },
  ] as const)('REQ-RT-043 WORLD_ACTION starts no $action with a held $key', (row) => {
    const inventory = emptyInventoryState(HERO);
    const held = item(inventory, row.key);
    inventory.equip.weapon = held;
    const before = structuredClone(inventory);

    expect(start(inventory, row.target, row.action, row.key, held.id)).toMatchObject({
      ok: false,
      code: 'ACTION_REJECTED',
    });
    expect(inventory).toEqual(before);
  });
});
