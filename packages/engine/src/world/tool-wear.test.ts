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
  itemId?: string,
  active = toolKey,
) {
  const world = createServerWorld('camping', 'wear-map', 'wear-seed', HERO, NO_GEAR, testGame());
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
      durability: { current: 100000, max: 100000 },
    },
  };
  return actWorld(
    { world, inventory, progress: emptyProgressState(HERO), heroId: HERO, now: 1, client },
    { heroId: HERO, coordinates: at, actionType, toolKey, now: 1 },
  );
}

describe('server tool wear', () => {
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
});

describe('server tool wear in both hands and on the table', () => {
  it('REQ-TOOL-WEAR-15: selecting a broken axe refuses the action with a whole axe still in hand', () => {
    const inventory = emptyInventoryState(HERO);
    const broken = item(inventory, 'axe');
    inventory.equip.weapon = item(inventory, 'axe');
    inventory.equip.shield = { ...broken, token: { ...broken.token, durability: 0 } };

    const cut = start(inventory, 'tree', EHexActionType.CUT, 'axe', broken.id);
    expect(cut).toMatchObject({
      ok: false,
      code: 'ACTION_REJECTED',
      events: [{ type: 'HEX_ACTION_START_REJECTED', payload: { message: 'Tool is broken!' } }],
    });
  });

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
});
