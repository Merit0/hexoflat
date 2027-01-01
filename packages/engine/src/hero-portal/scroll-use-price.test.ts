import { describe, expect, it } from 'vitest';
import { freeNeighbour, putObject, runOf, snapshotOf } from '../chests/chest-test-setup';
import { usePriceOf } from '../content/content-accessors';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState, inventoryStateSchema, mintItem } from '../inventory/inventory-state';
import { actionWillCost } from '../knowledge/will';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { resolveItemTooltip } from '../utils/inventory/item-tooltip';
import { productionGame } from '../world/game-boards-test-setup';
import { createServerWorldWithoutHero, teleportHero } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { tokenCellOf, tokenOnBoard } from '../world/token-commands';
import { withTokensLaidOut } from '../world/token-layout';
import { openHeroPortal } from './interaction';
import { HERO_PORTAL_LIFETIME_MS } from './state';

const { HERO_PORTAL: SCROLL, HERO_PORTAL_ENDPOINT: ENDPOINT } = HEXOBJECT_KEYS;
const HERO = 'hero-1';
const PRICE = 10;

function setup({ will = 30, amount = 3 } = {}) {
  const game = productionGame();
  const open = (key: 'camping' | 'silesia', id: string) =>
    withTokensLaidOut(createServerWorldWithoutHero(key, id, 'seed', HERO, NO_GEAR, game), 'DRAWN');
  const camp = open('camping', 'camp');
  const world = open('silesia', 'origin');
  const hero = { columnIndex: 9, rowIndex: 6 };
  teleportHero(world, hero);
  const at = freeNeighbour(world, hero);
  const inventory = emptyInventoryState(HERO);
  const scroll = mintItem(inventory, SCROLL, amount);
  inventory.equip.weapon = scroll;
  const run = {
    ...runOf(world, { inventory }),
    game,
    loadStored: () => camp,
  };
  run.progress.teleport = true;
  run.progress.knowledge.current = will;
  const use = (toolId = scroll.id) => openHeroPortal(run, { action: 'USE', toolId, at });
  const state = () => [
    snapshotOf(world),
    snapshotOf(camp),
    structuredClone(run.progress),
    structuredClone(run.inventory),
    game.croupier.nextTokenSerial,
  ];
  return { run, use, state, world, camp, at, scroll };
}

function opened(outcome: ReturnType<typeof openHeroPortal>) {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome;
}

describe('the Will price of the Teleport Scroll', () => {
  it('REQ-TM-033 each reader of the price gives 10', () => {
    const token = HexObjectFactory.create('play:t1', SCROLL);

    expect(usePriceOf(SCROLL)).toBe(PRICE);
    expect(actionWillCost(token, EHexActionType.USE)).toBe(PRICE);
    expect(resolveItemTooltip(SCROLL, { teleport: true }).use?.will).toBe(PRICE);
  });

  it.each([30, PRICE])('REQ-TM-034 a successful USE charges 10 of %i Will', (will) => {
    const { use } = setup({ will });
    const { progress, events } = opened(use());

    expect(progress.knowledge.current).toBe(will - PRICE);
    expect(events.filter(({ type }) => type === 'WILL_SPENT')).toMatchObject([
      { payload: { amount: PRICE, reason: 'action' } },
    ]);
  });
});

describe('the scroll that USE consumes', () => {
  it.each([
    [3, 2],
    [1, undefined],
  ])('REQ-TM-035 a stack of %i leaves %s', (amount, left) => {
    const { use } = setup({ amount });

    expect(opened(use()).inventory.equip.weapon?.amount).toBe(left);
  });

  it('REQ-TM-035 only the stack in the named hand loses a scroll', () => {
    const { run, use, scroll } = setup();
    const other = mintItem(run.inventory, SCROLL, 4);
    run.inventory.equip.shield = other;
    run.inventory.bag[0] = mintItem(run.inventory, SCROLL, 5);
    const { inventory } = opened(use(scroll.id));

    expect([inventory.equip.weapon, inventory.equip.shield, inventory.bag[0]]).toMatchObject([
      { amount: 2 },
      { amount: 4 },
      { amount: 5 },
    ]);
  });

  it('REQ-TM-044 the cell after USE has the same stored form', () => {
    const { use, scroll } = setup();
    const { inventory } = opened(use());

    expect(inventory.equip.weapon).toEqual({ ...scroll, amount: 2 });
    expect(inventoryStateSchema.parse(JSON.parse(JSON.stringify(inventory)))).toEqual(inventory);
  });
});

describe('a refused USE changes nothing', () => {
  it('REQ-TM-036 another item, an empty hand or a scroll in the bag opens no portal', () => {
    const { run, use, state, scroll } = setup();
    const sword = mintItem(run.inventory, HEXOBJECT_KEYS.SWORD, 1);
    run.inventory.equip.shield = sword;
    run.inventory.equip.weapon = null;
    run.inventory.bag[0] = scroll;
    const before = state();

    for (const toolId of [scroll.id, sword.id, `${HERO}:hand:weapon`])
      expect(use(toolId)).toMatchObject({ ok: false, code: 'NO_SCROLL' });
    expect(state()).toEqual(before);
  });

  it.each([0, PRICE - 1])('REQ-TM-037 %i Will keeps the scroll and places no endpoint', (will) => {
    const { use, state } = setup({ will });
    const before = state();

    expect(use()).toMatchObject({
      ok: false,
      code: 'INSUFFICIENT_WILL',
      events: [{ type: 'WILL_REJECTED' }],
    });
    expect(state()).toEqual(before);
  });

  it('REQ-TM-038 an occupied cell takes no Will and no scroll', () => {
    const { use, state, world, at } = setup();
    putObject(world, at, 'boulder');
    const before = state();

    expect(use()).toMatchObject({ ok: false, code: 'NO_PORTAL_SPACE', events: [] });
    expect(state()).toEqual(before);
  });
});

describe('the two portal endpoints', () => {
  it('REQ-TM-039 are separate endpoint tokens with one lifetime', () => {
    const { run, use, world, camp, at } = setup();
    const pair = opened(use()).progress.heroPortal!;

    expect(tokenOnBoard(world.map, pair.origin.tokenId)?.hexobjectKey).toBe(ENDPOINT);
    expect(tokenOnBoard(camp.map, pair.camp.tokenId)?.hexobjectKey).toBe(ENDPOINT);
    expect(pair.origin.tokenId).not.toBe(pair.camp.tokenId);
    expect(tokenCellOf(world.map, pair.origin.tokenId)?.coordinates).toEqual(at);
    expect(pair.expiresAt).toBe(run.now + HERO_PORTAL_LIFETIME_MS);
  });
});
