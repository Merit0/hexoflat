import { describe, expect, it } from 'vitest';
import { heldAmount } from '../aggregates/execute-player-command';
import { BACK_POOLS } from '../content/back-pools.content';
import { getMeta, getPrototype } from '../content/content-accessors';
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
import { tokenOnBoard } from '../world/token-commands';
import { besideCell, enter, HAND, take, travelRun } from './back-face-test-setup';
import { after, applied, BESIDE, expectRefused, pile, willOf } from './harvest-play-test-setup';
import { harvest, offeredTo, servedTo, toolRun } from './harvest-test-setup';
import { matchingInteractions } from './interaction-options';
import { actionFor, bareHanded, productionPile } from './production-harvest-test-setup';

const { CUT, MINE, TAKE } = EHexActionType;
const BOULDER: THexobjectKey = 'boulder';
const PRICE = { tree: 1, boulder: 2 } as const;
const LEGACY = /amount|maxAmount|quantity|regrow|isAvailable|yields|durability/;

function harvestTop(kind: 'tree' | 'boulder', count: number, wanted: string) {
  const { world, ids, top } = productionPile(kind, count, wanted);
  const { run, axe, pickaxe } = toolRun(world);
  const tool = kind === 'tree' ? axe : pickaxe;
  const outcome = applied(harvest(run, tool, top, actionFor(kind)));
  return { world, ids, top, run, outcome, tool, next: after(run, outcome) };
}

describe('REQ-RT-027 REQ-RT-028 the shipped tree and boulder', () => {
  it('REQ-RT-001 REQ-RT-027 REQ-RT-028 only the tree and the boulder can be harvested', () => {
    expect(CONTENT.tree.actions?.[CUT]).toMatchObject({ requiredTool: 'axe', willCost: 1 });
    expect(CONTENT.boulder.actions?.[MINE]).toMatchObject({ requiredTool: 'pickaxe', willCost: 2 });
    expect(CONTENT.boulder.stack).toEqual({ max: 5 });
    const harvestable = Object.values(CONTENT)
      .filter(
        ({ actions, twoSided }) => twoSided && TOOL_ACTIONS.some((action) => actions?.[action]),
      )
      .map(({ hexobjectKey }) => hexobjectKey);
    expect(harvestable.sort()).toEqual(['boulder', 'tree']);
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
      boulder: [
        ['stone', 75],
        ['diamond', 20],
        ['cave-entrance', 5],
      ],
    });
    expect(backFaceFailures()).toEqual([]);
  });

  it('REQ-RT-030 no content, token or view of a resource holds an amount', () => {
    for (const kind of ['tree', 'boulder'] as const) {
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
    ['boulder', 1, 'stone'],
    ['boulder', 5, 'stone'],
    ['boulder', 5, 'diamond'],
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
    const { world, top } = productionPile(BOULDER, 2, 'stone');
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

  it.each([
    ['axe', 'tree', CUT],
    ['pickaxe', BOULDER, MINE],
    ['hand', 'stone', TAKE],
  ] as const)('REQ-TM-047 %s acts on %s and is no target itself', (kind, target, action) => {
    const held = { id: 'tool', kind };

    expect(getMeta(kind).actions).toBeUndefined();
    expect(matchingInteractions(target, [held], 'silesia')).toEqual([{ toolId: 'tool', action }]);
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
  it('REQ-RT-025 the cave covers the boulders below it', () => {
    const { ids, next, tool } = harvestTop('boulder', 5, 'cave-entrance');

    expectRefused(next, () => harvest(next, tool, ids.at(-2)!, MINE), 'TOKEN_COVERED');
  });

  it('REQ-RT-023 REQ-RT-035 the cave keeps its profile over loads and opens', () => {
    const { world, top } = harvestTop('boulder', 3, 'cave-entrance');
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
    ['MINE', 'boulder', 3, 'stone'],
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
