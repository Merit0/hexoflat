import { describe, expect, it } from 'vitest';
import { heldAmount } from '../aggregates/execute-player-command';
import { BACK_POOLS } from '../content/back-pools.content';
import { getPrototype } from '../content/content-accessors';
import { CONTENT } from '../content/content-map';
import { backFaceFailures } from '../content/validate-two-sided';
import { EHexActionType, TOOL_ACTIONS } from '../enums/hex-action-type';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { parseCoordinateKey } from '../utils/hex-utils';
import { shows } from '../world/back-pool-test-setup';
import { FREE, idAt, idsAt, reload, TREE } from '../world/drawn-token-test-setup';
import { exploreCells, hideCells } from '../world/exploration-test-setup';
import { croupierOf } from '../world/game-boards';
import { teleportHero } from '../world/hero-presence-test-setup';
import { tokenCellOf, tokenOnBoard, tokensOnBoard } from '../world/token-commands';
import { besideCell, enter, HAND, SCHEME, take, travelRun } from './back-face-test-setup';
import { after, applied, BESIDE, expectRefused, pile, willOf } from './harvest-play-test-setup';
import { harvest, offeredTo, servedTo, toolRun } from './harvest-test-setup';
import { actionFor, bareHanded, productionPile } from './production-harvest-test-setup';

const { CUT, MINE } = EHexActionType;
const ROCK: THexobjectKey = 'rock';
const PRICE = { tree: 1, rock: 2 } as const;
const LEGACY = /amount|maxAmount|quantity|regrow|isAvailable|yields|durability/;

function harvestTop(kind: 'tree' | 'rock', count: number, wanted: string) {
  const { world, ids, top } = productionPile(kind, count, wanted);
  const { run, axe, pickaxe } = toolRun(world);
  const tool = kind === 'tree' ? axe : pickaxe;
  const outcome = applied(harvest(run, tool, top, actionFor(kind)));
  return { world, ids, top, run, outcome, tool, next: after(run, outcome) };
}

describe('REQ-RT-027 REQ-RT-028 the shipped tree and rock', () => {
  it('REQ-RT-001 REQ-RT-027 REQ-RT-028 only the tree and the rock can be harvested', () => {
    expect(CONTENT.tree.actions?.[CUT]).toMatchObject({ requiredTool: 'axe', willCost: 1 });
    expect(CONTENT.rock.actions?.[MINE]).toMatchObject({ requiredTool: 'pickaxe', willCost: 2 });
    expect(CONTENT.rock.stack).toEqual({ max: 5 });
    const harvestable = Object.values(CONTENT)
      .filter(
        ({ actions, twoSided }) => twoSided && TOOL_ACTIONS.some((action) => actions?.[action]),
      )
      .map(({ hexobjectKey }) => hexobjectKey);
    expect(harvestable.sort()).toEqual(['rock', 'tree']);
  });

  it('REQ-RT-027 REQ-RT-028 the pools hold the approved weights and no empty back', () => {
    const table = Object.fromEntries(
      Object.entries(BACK_POOLS).map(([id, { entries }]) => [
        id,
        entries.map(({ weight, outcome }) => [
          outcome.type === 'TOKEN' ? outcome.hexobjectKey : outcome.type,
          weight,
        ]),
      ]),
    );
    expect(table).toEqual({
      tree: [['wooden-log', 100]],
      rock: [
        ['stone', 75],
        ['diamond', 20],
        ['cave-entrance', 5],
      ],
    });
    expect(backFaceFailures()).toEqual([]);
  });

  it('REQ-RT-030 no content, token or view of a resource holds an amount', () => {
    for (const kind of ['tree', 'rock'] as const) {
      const { world, ids } = pile(kind, 1);
      const { run } = toolRun(world);
      for (const value of [
        CONTENT[kind],
        getPrototype(kind),
        tokenOnBoard(world.map, ids[0]),
        servedTo(run, ids[0]),
      ])
        expect(JSON.stringify(value)).not.toMatch(LEGACY);
    }
  });
});

describe('REQ-RT-032 the whole life of a shipped resource', () => {
  it.each([
    ['tree', 1, 'wooden-log'],
    ['rock', 1, 'stone'],
    ['rock', 5, 'stone'],
    ['rock', 5, 'diamond'],
  ] as const)('REQ-RT-032 a %s of a stack of %i shows a %s, and TAKE collects it', (...row) => {
    const [kind, count, item] = row;
    const { world, ids, top, run, outcome, next } = harvestTop(kind, count, item);

    expect(willOf(outcome)).toBe(willOf(run) - PRICE[kind]);
    expect(outcome.inventory).toEqual(run.inventory);
    expect(idsAt(world, FREE)).toEqual(ids);
    expect(outcome.events.filter(({ type }) => type === 'RESOURCE_HARVESTED')).toMatchObject([
      { payload: { action: actionFor(kind), hexobjectKey: kind, outcome: shows(item) } },
    ]);

    const hand = bareHanded(next);
    expect(servedTo(hand, top)).toMatchObject({ kind, face: 'BACK', activeKind: item });
    expect(offeredTo(hand, top)).toContainEqual([HAND, 'TAKE']);
    const taken = applied(take(hand, top));

    expect(willOf(taken)).toBe(willOf(next));
    expect(heldAmount(taken.inventory, item)).toBe(1);
    expect(idsAt(world, FREE)).toEqual(ids.slice(0, -1));
    expect(idsAt(reload(world), FREE)).toEqual(ids.slice(0, -1));
  });

  it('REQ-RT-034 each tool offers only its own action', () => {
    const { world, top } = productionPile(ROCK, 2, 'stone');
    exploreCells(world.map, parseCoordinateKey(TREE));
    const { run, axe, pickaxe } = toolRun(world);
    expect(offeredTo(run, top)).toEqual([[pickaxe, MINE]]);
    expect(offeredTo(bareHanded(run), top)).toEqual([]);

    const mined = after(run, harvest(run, pickaxe, top, MINE));
    expect(offeredTo(mined, top)).toEqual([]);

    const grove = toolRun(besideCell(TREE, '4:5'));
    expect(offeredTo(grove.run, idAt(TREE))).toEqual([[grove.axe, CUT]]);
    expectRefused(run, () => harvest(run, axe, top, MINE), 'INVALID_ACTION');
  });

  it('REQ-RT-032 the drawn tree is cut, taken and stays away after a load', () => {
    const world = besideCell(TREE, '4:5');
    const { run, axe } = toolRun(world);
    const cut = after(run, harvest(run, axe, idAt(TREE), CUT));
    const taken = applied(take(bareHanded(cut), idAt(TREE)));

    expect(heldAmount(taken.inventory, 'wooden-log')).toBe(1);
    expect(idsAt(reload(reload(world)), TREE)).toEqual([]);
  });
});

describe('REQ-RT-025 a cave that the pool selects', () => {
  it.each([5, 3, 1])('REQ-RT-025 the way in and out above a stack of %i rocks', (count) => {
    const { world, ids, top, next, tool } = harvestTop('rock', count, 'cave-entrance');
    const turned = structuredClone(tokenOnBoard(world.map, top)!);
    expect(turned.twoSided).toEqual({
      activeFace: 'BACK',
      outcome: shows('cave-entrance'),
      back: { construction: { delveProfileId: SCHEME } },
    });
    if (count > 1)
      expectRefused(next, () => harvest(next, tool, ids.at(-2)!, MINE), 'TOKEN_COVERED');

    const visitor = travelRun(world, { progress: next.progress });
    expect(offeredTo(visitor, top)).toContainEqual([HAND, 'ENTER']);
    const inside = enter(visitor, top);
    if (!inside.ok) throw new Error(inside.code);
    expect(Object.values(inside.progress.delves!.records)).toMatchObject([{ profileId: SCHEME }]);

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
    for (const id of ids.slice(0, -1))
      expect(tokenOnBoard(world.map, id)?.twoSided).toEqual({ activeFace: 'FRONT' });
  });

  it('REQ-RT-023 REQ-RT-035 the cave keeps its profile over loads and opens', () => {
    const { world, top } = harvestTop('rock', 3, 'cave-entrance');
    const loaded = reload(reload(world));
    exploreCells(loaded.map, parseCoordinateKey(FREE));
    teleportHero(loaded, parseCoordinateKey(BESIDE));
    croupierOf(loaded.map).restoreTokenSerial(croupierOf(world.map).nextTokenSerial);

    expect(tokenOnBoard(loaded.map, top)).toEqual(tokenOnBoard(world.map, top));
    expect(enter(travelRun(loaded), top)).toMatchObject({ ok: true });
  });
});

describe('REQ-RT-033 a resource under fog', () => {
  it.each([
    ['CUT', 'tree', 1, 'wooden-log'],
    ['MINE', 'rock', 3, 'stone'],
  ] as const)('REQ-RT-033 %s on a fogged %s is refused and changes nothing', (...row) => {
    const [, kind, count, item] = row;
    const { world, top } = productionPile(kind, count, item);
    const { run, axe, pickaxe } = toolRun(world);
    const tool = kind === 'tree' ? axe : pickaxe;
    hideCells(world.map, parseCoordinateKey(FREE));

    expectRefused(run, () => harvest(run, tool, top, actionFor(kind)), 'HIDDEN');

    expect(servedTo(run, top)).toBeUndefined();
    expect(tokenOnBoard(world.map, top)?.twoSided).toEqual({ activeFace: 'FRONT' });
    exploreCells(world.map, parseCoordinateKey(FREE));
    expect(harvest(run, tool, top, actionFor(kind)).ok).toBe(true);
  });
});
