import { describe, expect, it, vi } from 'vitest';
import type * as BackPools from '../content/back-pools.content';
import type * as ContentMap from '../content/content-map';
import { EHexActionType } from '../enums/hex-action-type';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { CAMP_LOCATION, LOCATION_KEYS } from '../registry/location-key';
import { parseCoordinateKey } from '../utils/hex-utils';
import { writeOutcome } from '../world/back-outcome-test-setup';
import { COIN_BOULDER, HOLLOW_BOULDER, shows } from '../world/back-pool-test-setup';
import { HERO, idsAt, put, silesia } from '../world/drawn-token-test-setup';
import type * as EnabledTokenKinds from '../world/enabled-token-kinds';
import { exploreCells } from '../world/exploration-test-setup';
import { flipToken } from '../world/token-flip';
import { GameBoards } from '../world/game-boards';
import { productionGame } from '../world/game-boards-test-setup';
import { createServerWorld, teleportHero } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { tokenOnBoard } from '../world/token-commands';
import { enter, HAND, take, travelRun } from './back-face-test-setup';
import { CAVE_BOULDER, HOLLOW_TREE, PINE } from './harvest-content-test-setup';
import { applied, expectRefused, pile, willOf } from './harvest-play-test-setup';
import { harvest, offeredTo, toolRun } from './harvest-test-setup';
import { interactionOptions } from './interaction-options';
import { runOf } from '../chests/chest-test-setup';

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
const CELL = '7:6';
const SLOTS = [
  { id: 'axe-1', kind: 'axe' },
  { id: 'pickaxe-1', kind: 'pickaxe' },
];

function campPile(kind: THexobjectKey, count = 1) {
  const world = createServerWorld('camping', 'camp', 'seed', HERO, NO_GEAR, productionGame());
  teleportHero(world, parseCoordinateKey('7:5'));
  exploreCells(world.map, parseCoordinateKey(CELL));
  put(world, CELL, kind, count);
  return { world, ids: idsAt(world, CELL) };
}

const RESOURCES = [
  { kind: PINE, action: CUT, tool: 'axe', count: 1 },
  { kind: HOLLOW_TREE, action: CUT, tool: 'axe', count: 1 },
  { kind: COIN_BOULDER, action: MINE, tool: 'pickaxe', count: 1 },
  { kind: HOLLOW_BOULDER, action: MINE, tool: 'pickaxe', count: 5 },
  { kind: CAVE_BOULDER, action: MINE, tool: 'pickaxe', count: 3 },
] as const;

describe('REQ-RT-042 REQ-RT-043 no harvest in the camp', () => {
  it.each(RESOURCES)('REQ-RT-042 the camp offers no $action on $kind', ({ kind, count }) => {
    const { world, ids } = campPile(kind, count);
    const { run } = toolRun(world);

    expect(ids.flatMap((id) => offeredTo(run, id))).toEqual([]);
  });

  it.each(RESOURCES)(
    'REQ-RT-043 a direct $action on $kind is refused with the right tool, whatever the Will',
    ({ kind, action, tool, count }) => {
      const { world, ids } = campPile(kind, count);
      const top = ids.at(-1)!;
      for (const will of [0, 50]) {
        const { run, ...tools } = toolRun(world, will);
        const { tokenEvents } = GameBoards.ofBoard(world.map);
        const events = structuredClone(tokenEvents.peek());

        expectRefused(run, () => harvest(run, tools[tool], top, action), 'INVALID_ACTION');

        expect(tokenEvents.peek()).toEqual(events);
        expect(tokenOnBoard(world.map, top)?.twoSided).toEqual({ activeFace: 'FRONT' });
      }
    },
  );

  it('REQ-RT-043 a refusal keeps an outcome that the token already holds', () => {
    const { world, ids } = campPile(COIN_BOULDER);
    writeOutcome(world, ids[0], shows('coins'));
    const { run, pickaxe } = toolRun(world);

    expectRefused(run, () => harvest(run, pickaxe, ids[0], MINE), 'INVALID_ACTION');

    expect(tokenOnBoard(world.map, ids[0])?.twoSided).toEqual({
      activeFace: 'FRONT',
      outcome: shows('coins'),
    });
  });

  it('REQ-RT-042 only the camp takes the tool actions away', () => {
    const offered = LOCATION_KEYS.filter((location) =>
      [PINE, COIN_BOULDER].every((kind) => interactionOptions(kind, SLOTS, location).length === 1),
    );

    expect(offered).toEqual(LOCATION_KEYS.filter((location) => location !== CAMP_LOCATION));
  });

  it('REQ-RT-045 TAKE and ENTER work in the camp as before', () => {
    const { world, ids } = campPile(COIN_BOULDER);
    flipToken(world.map, ids[0], world.worldSeed);
    const bare = runOf(world);
    expect(offeredTo(bare, ids[0])).toContainEqual([HAND, 'TAKE']);
    applied(take(bare, ids[0]));
    expect(idsAt(world, CELL)).toEqual([]);

    put(world, CELL, 'homeland-gate');
    const [gate] = idsAt(world, CELL);
    const visitor = { ...travelRun(world), loadStored: () => silesia() };
    expect(offeredTo(visitor, gate)).toContainEqual([HAND, 'ENTER']);
    expect(enter(visitor, gate)).toMatchObject({ ok: true });
  });
});

describe('REQ-RT-041 REQ-RT-044 the tool outside the camp', () => {
  it.each([
    { kind: HOLLOW_BOULDER, action: MINE, tool: 'pickaxe', price: 2, count: 5 },
    { kind: HOLLOW_TREE, action: CUT, tool: 'axe', price: 1, count: 1 },
  ] as const)('REQ-RT-041 REQ-RT-044 repeated $action costs $price and keeps the tool', (row) => {
    const { world, ids } = pile(row.kind, row.count);
    const { run: first, ...tools } = toolRun(world, 50);
    const inventory = structuredClone(first.inventory);
    let run = first;

    for (const id of [...ids].reverse()) {
      const outcome = applied(harvest(run, tools[row.tool], id, row.action));
      expect(willOf(outcome)).toBe(willOf(run) - row.price);
      run = { ...run, ...outcome };
    }

    expect(run.inventory).toEqual(inventory);
  });
});
