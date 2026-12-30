import { describe, expect, it, vi } from 'vitest';
import { heldAmount } from '../aggregates/execute-player-command';
import { runOf } from '../chests/chest-test-setup';
import type * as BackPools from '../content/back-pools.content';
import type * as ContentMap from '../content/content-map';
import { EHexActionType } from '../enums/hex-action-type';
import { emptyInventoryState } from '../inventory/inventory-state';
import { parseCoordinateKey } from '../utils/hex-utils';
import { writeOutcome } from '../world/back-outcome-test-setup';
import { COIN_BOULDER, EMPTY, HOLLOW_BOULDER, shows } from '../world/back-pool-test-setup';
import { FREE, HERO, idAt, idsAt, reload, tokenAt, TREE } from '../world/drawn-token-test-setup';
import type * as EnabledTokenKinds from '../world/enabled-token-kinds';
import { exploreCells } from '../world/exploration-test-setup';
import { croupierOf } from '../world/game-boards';
import { teleportHero } from '../world/hero-presence-test-setup';
import { tokenCellOf, tokenOnBoard, tokensOnBoard } from '../world/token-commands';
import { EGG } from '../world/two-sided-test-setup';
import {
  besideCell,
  enter,
  HAND,
  SCHEME,
  stateOf,
  take,
  travelRun,
  writeScheme,
} from './back-face-test-setup';
import { CAVE_BOULDER, HOLLOW_TREE, PINE, PLAIN_BOULDER } from './harvest-content-test-setup';
import { after, applied, BESIDE, expectRefused, pile, willOf } from './harvest-play-test-setup';
import { harvest, holdTool, offeredTo, servedTo, toolRun } from './harvest-test-setup';

vi.mock('../content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithHarvest } = await import('./harvest-content-test-setup');
  return { ...original, CONTENT: contentWithHarvest(original.CONTENT) };
});
vi.mock('../content/back-pools.content', async (importOriginal) => {
  const { TEST_POOLS: pools } = await import('../world/back-pool-test-setup');
  return { ...(await importOriginal<typeof BackPools>()), BACK_POOLS: pools };
});
vi.mock('../world/enabled-token-kinds', async (importOriginal) => {
  const { kindsWithHarvest } = await import('./harvest-content-test-setup');
  return kindsWithHarvest(await importOriginal<typeof EnabledTokenKinds>());
});

const { CUT, MINE } = EHexActionType;
const FAR = '4:8';

describe('REQ-RT-001 REQ-RT-002 the tool and its price', () => {
  it.each([
    ['the axe cuts for 1 Will', PINE, CUT, 'axe', 1],
    ['the pickaxe mines for 2 Will', COIN_BOULDER, MINE, 'pickaxe', 2],
  ] as const)('REQ-RT-001 %s, one time', (_title, kind, action, tool, price) => {
    const { world, ids } = pile(kind);
    const { run, ...tools } = toolRun(world);
    const outcome = applied(harvest(run, tools[tool], ids[0], action));

    expect(willOf(outcome)).toBe(willOf(run) - price);
    const spent = outcome.events.filter(({ type }) => type === 'WILL_SPENT');
    expect(spent).toMatchObject([{ payload: { amount: price, reason: 'action', ref: ids[0] } }]);
    expect(outcome.inventory).toEqual(run.inventory);
  });

  it('REQ-RT-001 the last points of Will are enough and one less is refused', () => {
    const { world, ids } = pile(COIN_BOULDER, 2);
    const poor = toolRun(world, 1);
    expectRefused(
      poor.run,
      () => harvest(poor.run, poor.pickaxe, ids[1], MINE),
      'INSUFFICIENT_WILL',
    );
    const exact = toolRun(world, 2);
    expect(willOf(applied(harvest(exact.run, exact.pickaxe, ids[1], MINE)))).toBe(0);
  });

  it('REQ-RT-002 a wrong tool, a bare hand and a tool in the bag are refused', () => {
    const { world, ids } = pile(COIN_BOULDER);
    const { run, axe } = toolRun(world);
    expectRefused(run, () => harvest(run, axe, ids[0], MINE), 'INVALID_ACTION');
    expectRefused(run, () => harvest(run, axe, ids[0], CUT), 'INVALID_ACTION');

    const inventory = emptyInventoryState(HERO);
    const pickaxe = holdTool(inventory, 'pickaxe', 'weapon');
    inventory.bag[0] = inventory.equip.weapon;
    inventory.equip.weapon = null;
    const bare = runOf(world, { inventory });
    expectRefused(bare, () => harvest(bare, HAND, ids[0], MINE), 'INVALID_ACTION');
    expectRefused(bare, () => harvest(bare, pickaxe, ids[0], MINE), 'INVALID_ACTION');
  });
});

describe('REQ-RT-003 REQ-RT-004 what the hero can harvest', () => {
  it.each([
    ['a boulder with one side', PLAIN_BOULDER, MINE],
    ['a token with two sides and no tool action', EGG, CUT],
  ] as const)('REQ-RT-003 %s offers no harvest', (_title, kind, action) => {
    const { world, ids } = pile(kind);
    const { run, axe, pickaxe } = toolRun(world);
    expect(offeredTo(run, ids[0])).toEqual([]);
    const tool = action === CUT ? axe : pickaxe;
    expectRefused(run, () => harvest(run, tool, ids[0], action), 'INVALID_ACTION');
  });

  it('REQ-RT-004 a covered, far, hidden or missing boulder is refused', () => {
    const { world, ids } = pile(COIN_BOULDER, 2);
    const { run, pickaxe } = toolRun(world);
    const mine = (id: string) => () => harvest(run, pickaxe, id, MINE);
    expectRefused(run, mine(ids[0]), 'TOKEN_COVERED');
    expectRefused(run, mine('play:t99'), 'HIDDEN');
    teleportHero(world, parseCoordinateKey(FAR));
    expectRefused(run, mine(ids[1]), 'NOT_ADJACENT');
  });

  it('REQ-RT-004 a concealed boulder is refused as hidden', () => {
    const { world, ids } = pile(COIN_BOULDER);
    const token = tokenOnBoard(world.map, ids[0])!;
    croupierOf(world.map).changeTokenState(world.map, ids[0], { ...token, concealed: true });
    const { run, pickaxe } = toolRun(world);
    expectRefused(run, () => harvest(run, pickaxe, ids[0], MINE), 'HIDDEN');
  });
});

describe('REQ-RT-008 REQ-RT-011 a collectible on the back', () => {
  it('REQ-RT-006 REQ-RT-011 five boulders, one harvest, one TAKE, four boulders', () => {
    const { world, ids } = pile(COIN_BOULDER, 5);
    const top = ids[4];
    const lower = structuredClone(ids.slice(0, 4).map((id) => tokenOnBoard(world.map, id)));
    const front = structuredClone(tokenOnBoard(world.map, top)!);
    const { run, pickaxe } = toolRun(world);
    expect(offeredTo(run, top)).toEqual([[pickaxe, MINE]]);

    const outcome = applied(harvest(run, pickaxe, top, MINE));

    expect(idsAt(world, FREE)).toEqual(ids);
    expect(tokenOnBoard(world.map, top)).toEqual({
      ...front,
      twoSided: { activeFace: 'BACK', outcome: shows('coins') },
    });
    expect(heldAmount(outcome.inventory, 'coins')).toBe(0);
    expect(outcome.events.at(-1)).toEqual({
      type: 'RESOURCE_HARVESTED',
      payload: {
        heroId: HERO,
        action: MINE,
        tokenId: top,
        hexobjectKey: COIN_BOULDER,
        at: parseCoordinateKey(FREE),
        outcome: shows('coins'),
        dimension: 'earth',
      },
    });

    const turned = { ...after(run, outcome), inventory: emptyInventoryState(HERO) };
    expect(servedTo(turned, top)).toMatchObject({
      kind: COIN_BOULDER,
      face: 'BACK',
      activeKind: 'coins',
    });
    expect(offeredTo(turned, top)).toContainEqual([HAND, 'TAKE']);
    expectRefused(run, () => harvest(run, pickaxe, ids[3], MINE), 'TOKEN_COVERED');

    const taken = after(turned, take(turned, top));
    expect(heldAmount(taken.inventory, 'coins')).toBe(1);
    expect(idsAt(world, FREE)).toEqual(ids.slice(0, 4));
    expect(ids.slice(0, 4).map((id) => tokenOnBoard(world.map, id))).toEqual(lower);
    expect(offeredTo(run, ids[3])).toEqual([[pickaxe, MINE]]);
  });

  it('REQ-RT-008 a refused TAKE keeps the turned token', () => {
    const { world, ids } = pile(COIN_BOULDER, 2);
    const { run, pickaxe } = toolRun(world, 2);
    const next = after(run, harvest(run, pickaxe, ids[1], MINE));
    const bare = { ...next, inventory: emptyInventoryState(HERO) };
    expectRefused(bare, () => take(bare, ids[1]), 'INSUFFICIENT_WILL');
    expect(servedTo(bare, ids[1])).toMatchObject({ face: 'BACK', activeKind: 'coins' });
  });

  it('REQ-RT-008 REQ-RT-014 the turned token is taken after two loads', () => {
    const { world, ids } = pile(PINE);
    const { run, axe } = toolRun(world);
    harvest(run, axe, ids[0], CUT);
    const loaded = reload(reload(world));
    exploreCells(loaded.map, parseCoordinateKey(FREE));
    teleportHero(loaded, parseCoordinateKey(BESIDE));

    const taken = applied(take(runOf(loaded), ids[0]));

    expect(heldAmount(taken.inventory, 'coins')).toBe(1);
    expect(idsAt(reload(loaded), FREE)).toEqual([]);
  });
});

describe('REQ-RT-010 an empty back', () => {
  it.each([
    ['boulder', HOLLOW_BOULDER, MINE, 5, 2],
    ['tree', HOLLOW_TREE, CUT, 1, 1],
  ] as const)('REQ-RT-010 removes one %s and pays the price', (_t, kind, action, count, price) => {
    const { world, ids } = pile(kind, count);
    const left = ids.slice(0, -1);
    const top = ids.at(-1)!;
    const lower = structuredClone(left.map((id) => tokenOnBoard(world.map, id)));
    const { run, axe, pickaxe } = toolRun(world);
    const tool = action === CUT ? axe : pickaxe;

    const outcome = applied(harvest(run, tool, top, action));

    expect(willOf(outcome)).toBe(willOf(run) - price);
    expect(outcome.inventory).toEqual(run.inventory);
    expect(outcome.events.at(-1)).toMatchObject({
      type: 'RESOURCE_HARVESTED',
      payload: { tokenId: top, outcome: EMPTY },
    });
    expect(idsAt(world, FREE)).toEqual(left);
    expect(left.map((id) => tokenOnBoard(world.map, id))).toEqual(lower);
    if (left.length) expect(offeredTo(run, left.at(-1)!)).toEqual([[tool, action]]);
    expect(idsAt(reload(reload(world)), FREE)).toEqual(left);
  });

  it('REQ-RT-010 a drawn tree with an empty back stays away after a load', () => {
    const world = besideCell(TREE, '4:5');
    writeOutcome(world, idAt(TREE), EMPTY);
    const { run, axe } = toolRun(world);
    applied(harvest(run, axe, idAt(TREE), CUT));
    expect(tokenAt(world, TREE)).toBeNull();
    expect(tokenAt(reload(reload(world)), TREE)).toBeNull();
  });
});

describe('REQ-RT-009 an entrance on the back', () => {
  it.each([5, 3, 1])(
    'REQ-RT-009 REQ-RT-011 a cave shows above the lower boulders of a stack of %i',
    (count) => {
      const { world, ids } = pile(CAVE_BOULDER, count);
      const top = ids.at(-1)!;
      writeOutcome(world, top, shows('cave-entrance'));
      writeScheme(world, top, SCHEME);
      const { run, pickaxe } = toolRun(world);

      const mined = after(run, harvest(run, pickaxe, top, MINE));

      expect(mined.world).toBe(world);
      const turned = structuredClone(tokenOnBoard(world.map, top)!);
      expect(turned.twoSided).toEqual({
        activeFace: 'BACK',
        outcome: shows('cave-entrance'),
        back: { construction: { delveProfileId: SCHEME } },
      });
      if (count > 1)
        expectRefused(mined, () => harvest(mined, pickaxe, ids.at(-2)!, MINE), 'TOKEN_COVERED');

      const visitor = travelRun(world, { progress: mined.progress });
      expect(offeredTo(visitor, top)).toContainEqual([HAND, 'ENTER']);
      const inside = enter(visitor, top);
      if (!inside.ok) throw new Error(inside.code);
      const { map } = inside.destination;
      const exit = tokensOnBoard(map).find(({ hexobjectKey }) => hexobjectKey === 'cave-exit')!;
      exploreCells(map, tokenCellOf(map, exit.id)!.coordinates);
      const home = enter(
        { ...visitor, world: inside.destination, progress: inside.progress },
        exit.id,
      );
      expect(home).toMatchObject({ ok: true });
      expect(idsAt(world, FREE)).toEqual(ids);
      expect(tokenOnBoard(world.map, top)).toEqual(turned);
    },
  );
});

describe('REQ-RT-026 a turned cave without a usable delve profile', () => {
  it.each([
    ['no profile', undefined],
    ['an unknown profile', 'no-such-cave'],
  ])('REQ-RT-026 ENTER with %s is refused and changes nothing', (_title, scheme) => {
    const { world, ids } = pile(CAVE_BOULDER, 2);
    writeOutcome(world, ids[1], shows('cave-entrance'));
    if (scheme) writeScheme(world, ids[1], scheme);
    const { run, pickaxe } = toolRun(world);
    const { progress } = after(run, harvest(run, pickaxe, ids[1], MINE));
    const visitor = travelRun(world, { progress });
    expect(offeredTo(visitor, ids[1])).toContainEqual([HAND, 'ENTER']);
    const before = stateOf(visitor);

    expect(enter(visitor, ids[1])).toEqual({
      ok: false,
      code: 'UNKNOWN_DELVE_PROFILE',
      events: [],
      effects: [],
    });
    expect(stateOf(visitor)).toEqual(before);
  });
});
