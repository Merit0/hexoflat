import { describe, expect, it } from 'vitest';
import { fogInventory, NO_GEAR } from '../map/hero-fog-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { freeNeighbour, runOf } from '../chests/chest-test-setup';
import { projectedBoardOf, projectWorldForClient } from './client-projection';
import { serializeWorld, type ServerWorld } from './server-world';
import { playStaticBoard, STATIC_BOARDS } from './static-board-test-setup';
import { travelWorld } from './travel';
import { stepWorld } from './world-commands';
import { applyWorldFixture } from './world-fixtures';
import { testGame } from './game-boards-test-setup';
import { tokenOn } from './token-commands';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';

const HERO = 'hero-1';

function revealedKeys(world: ServerWorld): Set<string> {
  return new Set(
    world.map.cells
      .filter((tile) => tile.isRevealed)
      .map((tile) => coordinateKey(tile.coordinates)),
  );
}

function sightOf(world: ServerWorld, radius: number): string[] {
  const at = world.heroCoordinates!;
  return world.map.cells
    .filter((tile) => hexDistance(at, tile.coordinates) <= radius && !tile.isRevealed)
    .map((tile) => coordinateKey(tile.coordinates));
}

function fogEvents(events: readonly { type: string; payload?: unknown }[]) {
  return events.filter((event) => event.type === 'FOG_REVEALED') as {
    type: 'FOG_REVEALED';
    payload: { mapId: string; coords: { columnIndex: number; rowIndex: number }[]; reason: string };
  }[];
}

describe('STATIC-BOARD:projection the client gets no token under fog', () => {
  it.each(STATIC_BOARDS)('M8 %s: no projected unrevealed tile carries a token', (key) => {
    const { world } = playStaticBoard(key);
    const projected = projectWorldForClient(serializeWorld(world), 'PLAYER');
    for (const cell of projected.cells.filter(({ kind }) => kind === 'hidden'))
      expect(cell).toEqual({ kind: 'hidden', coordinates: cell.coordinates });
  });

  it('a generated board is fogged like a static board: no token under fog, a seen tile in full', () => {
    const world = createServerWorld('cave', 'cave-map', 'seed', HERO, NO_GEAR, testGame());
    const raw = serializeWorld(world);
    expect(raw.map.tiles.some((tile) => !tile.isRevealed)).toBe(true);
    expect(projectedBoardOf(world, 'PLAYER')).toBe('FOGGED');
    const projected = projectWorldForClient(raw, 'PLAYER').cells;
    raw.map.tiles.forEach((tile, index) => {
      expect(projected[index]).toMatchObject({
        coordinates: tile.coordinates,
        kind: tile.isRevealed ? 'revealed' : 'hidden',
      });
    });
  });

  it('C0 a saved world without a descriptor is fogged only on a delve level', () => {
    const cave = createServerWorld('cave', 'old-cave', 'seed', HERO, NO_GEAR, testGame());
    const surface = createServerWorld('silesia', 'old-surface', 'seed', HERO, NO_GEAR, testGame());
    cave.descriptor = null;
    surface.descriptor = null;
    expect(projectedBoardOf(cave, 'PLAYER')).toBe('FOGGED');
    expect(projectedBoardOf(cave, 'DEV_WHOLE_BOARD')).toBe('UNFOGGED');
    expect(projectedBoardOf(surface, 'PLAYER')).toBe('UNFOGGED');
    const projected = projectWorldForClient(serializeWorld(cave), 'PLAYER');
    expect(projected.cells.some(({ kind }) => kind === 'hidden')).toBe(true);
    const stepped = stepWorld(runOf(cave), freeNeighbour(cave, cave.heroCoordinates!));
    if (!stepped.ok) throw new Error(stepped.code);
    expect(fogEvents(stepped.events)).toHaveLength(1);
  });

  it('the dev whole-board view reveals all cell facts', () => {
    const world = createServerWorld('silesia', 'dev-map', 'seed', HERO, NO_GEAR, testGame());
    const raw = serializeWorld(world);
    const whole = projectWorldForClient(raw, 'DEV_WHOLE_BOARD');
    const player = projectWorldForClient(raw, 'PLAYER');
    expect(projectedBoardOf(world, 'DEV_WHOLE_BOARD')).toBe('UNFOGGED');
    expect(projectedBoardOf(world, 'PLAYER')).toBe('FOGGED');
    expect(whole.cells.every(({ kind }) => kind === 'revealed')).toBe(true);
    expect(player.cells.some(({ kind }) => kind === 'hidden')).toBe(true);
    expect(whole.cells.map(({ coordinates }) => coordinates)).toEqual(
      raw.map.tiles.map(({ coordinates }) => coordinates),
    );
  });
});

describe('M9 sight with equipment on entry equals sight after a step', () => {
  const gear = fogInventory(2);

  function stepped(world: ServerWorld): ServerWorld {
    const outcome = stepWorld(
      runOf(world, { inventory: gear }),
      freeNeighbour(world, world.heroCoordinates!),
    );
    if (!outcome.ok) throw new Error(outcome.code);
    return outcome.world;
  }

  it.each<LocationKey>(['silesia', 'silesia-north'])('a new %s world', (key) => {
    const world = createServerWorld(key, `${key}-sight`, 'seed', HERO, gear, testGame());
    expect(sightOf(world, 3)).toEqual([]);
    expect(sightOf(stepped(world), 3)).toEqual([]);
  });
});

describe('FOG_REVEALED on a static board', () => {
  it('a step reports exactly the cells it revealed', () => {
    const world = createServerWorld('silesia', 'fog-event', 'seed', HERO, NO_GEAR, testGame());
    const before = revealedKeys(world);
    const outcome = stepWorld(runOf(world), freeNeighbour(world, world.heroCoordinates!));
    if (!outcome.ok) throw new Error(outcome.code);
    const added = [...revealedKeys(outcome.world)].filter((at) => !before.has(at)).sort();
    const [event, ...more] = fogEvents(outcome.events);
    expect(more).toEqual([]);
    expect(event.payload.mapId).toBe('fog-event');
    expect(event.payload.reason).toBe('step');
    expect(event.payload.coords.map(coordinateKey).sort()).toEqual(added);
  });

  it('a step that reveals nothing reports nothing', () => {
    const world = createServerWorld('silesia', 'fog-none', 'seed', HERO, NO_GEAR, testGame());
    for (const tile of world.map.cells) tile.isRevealed = true;
    const outcome = stepWorld(runOf(world), freeNeighbour(world, world.heroCoordinates!));
    if (!outcome.ok) throw new Error(outcome.code);
    expect(fogEvents(outcome.events)).toEqual([]);
  });

  it('crossing to the next board reports the arrival on that board', () => {
    const world = createServerWorld('silesia', 'fog-cross', 'seed', HERO, NO_GEAR, testGame());
    teleportHero(world, {
      ...world.map.cells.find((tile) => tile.mapConnector === 'N')!.coordinates,
    });
    const outcome = travelWorld(
      {
        ...runOf(world),
        loadStored: () => null,
        loadById: () => null,
        create: (key: LocationKey) => {
          const fresh = createServerWorld(key, `fresh-${key}`, 'seed', HERO, NO_GEAR, testGame());
          for (const tile of fresh.map.cells) tile.isRevealed = false;
          return fresh;
        },
        game: testGame(),
      },
      { kind: 'exit' },
    );
    if (!outcome.ok) throw new Error(outcome.code);
    const [event] = fogEvents(outcome.events);
    expect(event.payload).toMatchObject({ mapId: 'fresh-silesia-north', reason: 'arrival' });
    expect(event.payload.coords.length).toBeGreaterThan(0);
  });

  it('a step on a generated board reports exactly the cells it revealed', () => {
    const world = createServerWorld('cave', 'fog-cave', 'seed', HERO, NO_GEAR, testGame());
    const before = revealedKeys(world);
    const outcome = stepWorld(runOf(world), freeNeighbour(world, world.heroCoordinates!));
    if (!outcome.ok) throw new Error(outcome.code);
    const added = [...revealedKeys(outcome.world)].filter((at) => !before.has(at)).sort();
    const [event, ...more] = fogEvents(outcome.events);
    expect(more).toEqual([]);
    expect(added.length).toBeGreaterThan(0);
    expect(event.payload).toMatchObject({ mapId: 'fog-cave', reason: 'step' });
    expect(event.payload.coords.map(coordinateKey).sort()).toEqual(added);
  });
});

describe('the e2e route fixture answers from the server map', () => {
  it.skip('routes to a free hex beside a token hidden under fog', () => {
    const world = createServerWorld('silesia', 'route-map', 'seed', HERO, NO_GEAR, testGame());
    const hidden = world.map.cells.find(
      (tile) =>
        !tile.isRevealed && tokenOn(world.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CAVE_ENTRANCE,
    )!;
    const found = applyWorldFixture(world, {
      kind: 'route-to-token',
      key: HEXOBJECT_KEYS.CAVE_ENTRANCE,
    })!;
    expect(found.coordinates).toEqual(hidden.coordinates);
    expect(hexDistance(found.route!.at(-1)!, hidden.coordinates)).toBe(1);
    expect(
      applyWorldFixture(world, { kind: 'route-to-token', key: HEXOBJECT_KEYS.TREE }),
    ).toBeNull();
  });
});
