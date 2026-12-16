import { describe, expect, it } from 'vitest';
import { fogInventory, NO_GEAR } from '../map/hero-fog-test-setup';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { freeNeighbour, openAction, putObject, runOf } from '../chests/chest-test-setup';
import {
  projectDiffsForClient,
  projectedBoardOf,
  projectTileForClient,
  projectWorldForClient,
} from './client-projection';
import { rebuildOutdatedDrawing } from './refresh-static-drawing';
import { serializeWorld, type ServerWorld } from './server-world';
import { deserializeWorldDocument, serializeWorldDocument } from './static-board-document';
import { playStaticBoard, STATIC_BOARDS } from './static-board-test-setup';
import { diffTiles, snapshotTiles } from './tile-diff';
import { travelWorld } from './travel';
import { actWorld, stepWorld } from './world-commands';
import { applyWorldFixture } from './world-fixtures';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';
import { servedTop } from './served-tile-test-setup';

const HERO = 'hero-1';
const CELL_FIELDS = ['coordinates', 'isRevealed', 'terrain', 'exit', 'imagePath', 'regionId'];

function revealedKeys(world: ServerWorld): Set<string> {
  return new Set(
    world.map.tiles
      .filter((tile) => tile.isRevealed)
      .map((tile) => coordinateKey(tile.coordinates)),
  );
}

function sightOf(world: ServerWorld, radius: number): string[] {
  const at = world.heroCoordinates!;
  return world.map.tiles
    .filter((tile) => hexDistance(at, tile.coordinates) <= radius && !tile.isRevealed)
    .map((tile) => coordinateKey(tile.coordinates));
}

function tileAtOf(world: ServerWorld, at: { columnIndex: number; rowIndex: number }) {
  return world.map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(at))!;
}

function fogEvents(events: readonly { type: string; payload?: unknown }[]) {
  return events.filter((event) => event.type === 'FOG_REVEALED') as {
    type: 'FOG_REVEALED';
    payload: { mapId: string; coords: { columnIndex: number; rowIndex: number }[]; reason: string };
  }[];
}

describe('STATIC-BOARD:projection the client gets no token under fog', () => {
  it.skip.each(STATIC_BOARDS)('M8 %s: no projected unrevealed tile carries a token', (key) => {
    const { world } = playStaticBoard(key);
    const projected = projectWorldForClient(serializeWorld(world), 'PLAYER');
    const seen = new Set<string>();
    for (const tile of projected.map.tiles) {
      if (tile.isRevealed || servedTop(tile)?.alwaysVisible) {
        seen.add(coordinateKey(tile.coordinates!));
        continue;
      }
      expect(servedTop(tile)).toBeNull();
      expect(tile.resourceSpawner).toBeNull();
      expect(tile.pendingAction).toBeNull();
      expect(tile).not.toHaveProperty('hiddenObject');
      expect(tile).not.toHaveProperty('movementBlocked');
      expect(tile).not.toHaveProperty('secretPathNumber');
    }
    for (const placement of projected.map.config)
      for (const at of placement.coordinates) expect(seen.has(coordinateKey(at))).toBe(true);
  });

  it.skip.each(STATIC_BOARDS)(
    '%s: a fogged cell keeps its cell, terrain and exit; a revealed tile is projected as before',
    (key) => {
      const { world } = playStaticBoard(key);
      const raw = serializeWorld(world).map.tiles;
      const projected = projectWorldForClient(serializeWorld(world), 'PLAYER').map.tiles;
      raw.forEach((tile, index) => {
        if (tile.isRevealed || servedTop(tile)?.alwaysVisible) {
          expect(projected[index]).toEqual(projectTileForClient(tile, 'UNFOGGED'));
          return;
        }
        for (const field of CELL_FIELDS)
          expect(projected[index][field as keyof typeof tile]).toEqual(
            tile[field as keyof typeof tile],
          );
      });
    },
  );

  it.skip('a static tile diff under fog carries no token, a revealed one carries it', () => {
    const world = createServerWorld('silesia', 'diff-map', 'seed', HERO, NO_GEAR, testGame());
    const fogged = world.map.tiles.find(
      (tile) => !tile.isRevealed && tokenIdOn(world.map, tile) === null,
    )!;
    const before = snapshotTiles(world.map);
    putTestToken(
      world.map,
      fogged,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.HEALTH_BOTTLE, fogged.coordinates),
        HEXOBJECT_KEYS.HEALTH_BOTTLE,
      ),
    );
    const [hidden] = projectDiffsForClient(diffTiles(before, world.map), 'FOGGED');
    expect(servedTop(hidden.tile)).toBeNull();
    fogged.isRevealed = true;
    const [shown] = projectDiffsForClient(diffTiles(before, world.map), 'FOGGED');
    expect(servedTop(shown.tile)?.hexobjectKey).toBe(HEXOBJECT_KEYS.HEALTH_BOTTLE);
  });

  it.skip('a generated board is fogged like a static board: no token under fog, a seen tile in full', () => {
    const world = createServerWorld('cave', 'cave-map', 'seed', HERO, NO_GEAR, testGame());
    const raw = serializeWorld(world);
    expect(raw.map.tiles.some((tile) => !tile.isRevealed && servedTop(tile))).toBe(true);
    expect(projectedBoardOf(world, 'PLAYER')).toBe('FOGGED');
    const projected = projectWorldForClient(raw, 'PLAYER').map.tiles;
    raw.map.tiles.forEach((tile, index) => {
      if (tile.isRevealed || servedTop(tile)?.alwaysVisible)
        expect(projected[index]).toEqual(projectTileForClient(tile, 'UNFOGGED'));
      else expect(servedTop(projected[index])).toBeNull();
    });
  });

  it.skip('C0 a saved world without a descriptor is fogged only on a delve level', () => {
    const cave = createServerWorld('cave', 'old-cave', 'seed', HERO, NO_GEAR, testGame());
    const surface = createServerWorld('silesia', 'old-surface', 'seed', HERO, NO_GEAR, testGame());
    cave.descriptor = null;
    surface.descriptor = null;
    expect(projectedBoardOf(cave, 'PLAYER')).toBe('FOGGED');
    expect(projectedBoardOf(cave, 'DEV_WHOLE_BOARD')).toBe('UNFOGGED');
    expect(projectedBoardOf(surface, 'PLAYER')).toBe('UNFOGGED');
    const projected = projectWorldForClient(serializeWorld(cave), 'PLAYER');
    expect(projected.map.tiles.some((tile) => !tile.isRevealed && servedTop(tile))).toBe(false);
    const stepped = stepWorld(runOf(cave), freeNeighbour(cave, cave.heroCoordinates!));
    if (!stepped.ok) throw new Error(stepped.code);
    expect(fogEvents(stepped.events)).toHaveLength(1);
  });

  it.skip('the dev whole-board view sends tokens under fog and keeps every fog flag', () => {
    const world = createServerWorld('silesia', 'dev-map', 'seed', HERO, NO_GEAR, testGame());
    const raw = serializeWorld(world);
    const whole = projectWorldForClient(raw, 'DEV_WHOLE_BOARD');
    const player = projectWorldForClient(raw, 'PLAYER');
    expect(projectedBoardOf(world, 'DEV_WHOLE_BOARD')).toBe('UNFOGGED');
    expect(projectedBoardOf(world, 'PLAYER')).toBe('FOGGED');
    expect(whole.map.tiles.some((tile) => !tile.isRevealed && servedTop(tile))).toBe(true);
    expect(player.map.tiles.some((tile) => !tile.isRevealed && servedTop(tile))).toBe(false);
    expect(whole.map.tiles.map((tile) => tile.isRevealed)).toEqual(
      raw.map.tiles.map((tile) => tile.isRevealed),
    );
    expect(whole.map.config).toEqual(raw.map.config);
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

  it('a board rebuilt from a newer drawing', () => {
    const world = createServerWorld('silesia', 'redrawn', 'seed', HERO, NO_GEAR, testGame());
    world.descriptor = { ...world.descriptor!, drawingHash: 'older' } as ServerWorld['descriptor'];
    const rebuilt = rebuildOutdatedDrawing(world, HERO, gear, testGame())!;
    expect(rebuilt.heroCoordinates).toEqual(world.heroCoordinates);
    expect(sightOf(rebuilt, 3)).toEqual([]);
  });

  it.skip('a saved static board loaded over a changed drawing moves the hero off a taken cell', () => {
    const world = createServerWorld('silesia', 'reloaded', 'seed', HERO, NO_GEAR, testGame());
    const tree = world.map.tiles.find(
      (tile) => tokenOn(world.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.TREE,
    )!;
    teleportHero(world, { ...tree.coordinates });
    const stored = JSON.parse(JSON.stringify(serializeWorldDocument(world))) as {
      board: { schemaVersion: string };
    };
    stored.board.schemaVersion = 'older';
    const loaded = deserializeWorldDocument(stored, { now: 0, sight: gear, game: testGame() });
    expect(loaded.heroCoordinates).not.toEqual(tree.coordinates);
    expect(sightOf(loaded, 3)).toEqual([]);
    const plain = deserializeWorldDocument(stored, { now: 0, sight: NO_GEAR, game: testGame() });
    expect(sightOf(plain, 1)).toEqual([]);
    expect(sightOf(plain, 3)).not.toEqual([]);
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
    for (const tile of world.map.tiles) tile.isRevealed = true;
    const outcome = stepWorld(runOf(world), freeNeighbour(world, world.heroCoordinates!));
    if (!outcome.ok) throw new Error(outcome.code);
    expect(fogEvents(outcome.events)).toEqual([]);
  });

  it('crossing to the next board reports the arrival on that board', () => {
    const world = createServerWorld('silesia', 'fog-cross', 'seed', HERO, NO_GEAR, testGame());
    teleportHero(world, { ...world.map.tiles.find((tile) => tile.exit === 'N')!.coordinates });
    const outcome = travelWorld(
      {
        ...runOf(world),
        loadStored: () => null,
        loadById: () => null,
        create: (key: LocationKey) => {
          const fresh = createServerWorld(key, `fresh-${key}`, 'seed', HERO, NO_GEAR, testGame());
          for (const tile of fresh.map.tiles) tile.isRevealed = false;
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

  function chestOn(key: LocationKey) {
    const world = createServerWorld(key, `fog-chest-${key}`, 'seed', HERO, NO_GEAR, testGame());
    const chest = freeNeighbour(world, world.heroCoordinates!);
    for (const tile of world.map.tiles) tile.isRevealed = false;
    putObject(world, chest, HEXOBJECT_KEYS.CHEST);
    tileAtOf(world, world.heroCoordinates!).isRevealed = true;
    return { world, chest };
  }

  it('opening a chest reports exactly the cells it revealed', () => {
    const { world, chest } = chestOn('silesia');
    const before = revealedKeys(world);
    const outcome = actWorld(runOf(world), openAction(chest));
    if (!outcome.ok) throw new Error(outcome.code);
    const opened = [...revealedKeys(outcome.world)].filter((key) => !before.has(key));
    const [event, ...rest] = fogEvents(outcome.events);
    expect(rest).toEqual([]);
    expect(event.payload).toMatchObject({ mapId: 'fog-chest-silesia', reason: 'chest' });
    expect(opened.length).toBeGreaterThan(0);
    expect(event.payload.coords.map(coordinateKey).sort()).toEqual(opened.sort());
  });

  it.skip('opening a chest on a generated board reports exactly the cells it revealed', () => {
    const { world, chest } = chestOn('cave');
    const before = revealedKeys(world);
    const outcome = actWorld(runOf(world), openAction(chest));
    if (!outcome.ok) throw new Error(outcome.code);
    const opened = [...revealedKeys(outcome.world)].filter((key) => !before.has(key));
    const [event, ...rest] = fogEvents(outcome.events);
    expect(rest).toEqual([]);
    expect(event.payload).toMatchObject({ mapId: 'fog-chest-cave', reason: 'chest' });
    expect(event.payload.coords.map(coordinateKey).sort()).toEqual(opened.sort());
  });

  it.skip('a step on a generated board reports exactly the cells it revealed', () => {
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
    const hidden = world.map.tiles.find(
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
