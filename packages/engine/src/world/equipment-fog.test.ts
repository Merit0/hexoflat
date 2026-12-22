import { describe, expect, it } from 'vitest';
import { fogInventory, NO_GEAR } from '../map/hero-fog-test-setup';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { freeNeighbour, runOf } from '../chests/chest-test-setup';
import { deserializeWorld, serializeWorld, type ServerWorld } from './server-world';
import { stepWorld } from './world-commands';
import { travelWorld, type TravelRun } from './travel';
import { enterPortalWorld, openPortalWorld } from './portal-world';
import { grantToDraft } from '../inventory/apply-stock';
import type { LocationKey } from '../registry/location-key';
import { testBoard, testGame } from './game-boards-test-setup';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';

const HERO = 'hero-1';

function hidden(world: ServerWorld): ServerWorld {
  for (const tile of world.map.cells) tile.isRevealed = false;
  return world;
}

function expectSight(world: ServerWorld, radius: number) {
  const at = world.heroCoordinates!;
  const within = world.map.cells.filter((tile) => hexDistance(at, tile.coordinates) <= radius);
  expect(within.length).toBeGreaterThan(7);
  expect(within.every((tile) => tile.isRevealed)).toBe(true);
}

function travelRun(world: ServerWorld): TravelRun {
  const camp = hidden(createServerWorld('camping', 'camp', 'seed', HERO, NO_GEAR, testGame()));
  return {
    ...runOf(world, { inventory: fogInventory(2) }),
    loadStored: (key) => (key === 'camping' ? camp : null),
    loadById: () => null,
    create: (key: LocationKey) =>
      hidden(createServerWorld(key, `fresh-${key}`, 'seed', HERO, NO_GEAR, testGame())),
    game: testGame(),
  };
}

describe('A01 server fog readers', () => {
  it.each([0, 1, 2])('a step uses equipped sight +%s, emits new fog and saves it', (bonus) => {
    const world = createServerWorld('silesia', 'sight', 'seed', HERO, NO_GEAR, testGame());
    world.map = testBoard({ id: 'sight', width: 11, height: 11 });
    teleportHero(world, { columnIndex: 5, rowIndex: 5 });
    hidden(world);
    const target = { columnIndex: 6, rowIndex: 5 };
    world.map.cells.find(
      (tile) => coordinateKey(tile.coordinates) === coordinateKey(target),
    )!.isRevealed = true;
    const inventory = bonus ? fogInventory(bonus) : fogInventory(2, false);
    const outcome = stepWorld(runOf(world, { inventory }), target);
    if (!outcome.ok) throw new Error(outcome.code);
    const radius = 1 + bonus;
    for (const tile of outcome.world.map.cells)
      expect(tile.isRevealed).toBe(hexDistance(target, tile.coordinates) <= radius);
    const fog = outcome.events.find(({ type }) => type === 'FOG_REVEALED');
    expect((fog?.payload as { coords: unknown[] }).coords).toHaveLength(3 * radius * (radius + 1));
    const restored = deserializeWorld(
      JSON.parse(JSON.stringify(serializeWorld(outcome.world))),
      testGame(),
    );
    expect(restored.map.cells.map((tile) => tile.isRevealed)).toEqual(
      outcome.world.map.cells.map((tile) => tile.isRevealed),
    );
  });

  it('a board crossing reveals the arrival with the equipped bonus', () => {
    const world = createServerWorld('silesia', 'fog-map', 'seed', HERO, NO_GEAR, testGame());
    teleportHero(world, { ...world.map.cells.find((tile) => tile.mapConnector)!.coordinates });
    const outcome = travelWorld(travelRun(world), { kind: 'exit' });
    if (!outcome.ok) throw new Error(outcome.code);
    expectSight(outcome.destination, 3);
  });

  it('entering a portal reveals the destination with the equipped bonus', () => {
    const world = createServerWorld('silesia', 'fog-map', 'seed', HERO, NO_GEAR, testGame());
    const run = travelRun(world);
    run.progress.knowledge.skills = { a_crest: 1, a_teleport: 6 };
    const draft = { current: run.inventory, events: [] };
    grantToDraft(draft, 'return-scroll', 1, 'dev');
    run.inventory = draft.current;
    const opened = openPortalWorld(run, freeNeighbour(world, world.heroCoordinates!));
    if (!opened.ok) throw new Error(opened.code);
    const outcome = enterPortalWorld({
      ...run,
      world: opened.world,
      progress: opened.progress,
      inventory: opened.inventory,
    });
    if (!outcome.ok) throw new Error(outcome.code);
    expectSight(outcome.destination, 3);
  });
});
