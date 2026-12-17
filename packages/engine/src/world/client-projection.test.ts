import { beforeAll, describe, expect, it } from 'vitest';
import {
  cosmeticSeedFor,
  InvalidClientCellError,
  projectWorldForClient,
  revealedCellsOf,
} from './client-projection';
import { clientWorldSnapshotSchema, serializeWorld } from './server-world';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { coordinateKey } from '../utils/hex-utils';
import { tokenIdOn } from './token-commands';
import { hiddenCellsOf } from './hero-sight-reveal';

function expectEngagementProjection() {
  const world = createServerWorld(
    'cave',
    'engagement-map',
    'expedition',
    'hero-1',
    NO_GEAR,
    testGame(),
  );
  const tile = world.map.tiles.find(
    (tile) => tile.terrain === 'ground' && !tokenIdOn(world.map, tile),
  )!;
  const key = HEXOBJECT_KEYS.LONE_SKELETON;
  const id = fixtureTokenId(key, tile.coordinates);
  putTestToken(world.map, tile, HexObjectFactory.create(id, key));
  const publicEngagement = {
    ambush: true,
    heroAt: { ...world.heroCoordinates! },
    heroIds: ['hero-1'],
    startItems: {},
  };
  world.engagement = { ...publicEngagement, squadId: id, squadIds: [id] };
  const at = coordinateKey(tile.coordinates);
  for (const isRevealed of [true, false]) {
    tile.isRevealed = isRevealed;
    const snapshot = projectWorldForClient(serializeWorld(world), 'PLAYER');
    expect(snapshot.cells.find(({ coordinates }) => coordinateKey(coordinates) === at)?.kind).toBe(
      isRevealed ? 'revealed' : 'hidden',
    );
    expect(snapshot.engagement).toEqual(publicEngagement);
    expect(clientWorldSnapshotSchema.parse(snapshot).engagement).toEqual(publicEngagement);
  }
}

describe.skip('what the client sees of a world seed', () => {
  let world = {} as ReturnType<typeof createServerWorld>;
  let sent = {} as ReturnType<typeof projectWorldForClient>;
  beforeAll(() => {
    world = createServerWorld('cave', 'map-1', 'expedition-secret', 'hero-1', NO_GEAR, testGame());
    sent = projectWorldForClient(serializeWorld(world), 'PLAYER');
  });

  it('hides the seed and omits squad ids from visible and fogged engagements', () => {
    expect(sent.worldSeed).toBe(cosmeticSeedFor(world.worldSeed));
    expect(sent.worldSeed).not.toBe(world.worldSeed);
    expect(JSON.stringify(sent)).not.toContain(world.worldSeed);
    expect(JSON.stringify(sent)).not.toContain('expedition-secret');
    expectEngagementProjection();
  });

  it('hides the descriptor seed the same way and keeps the rest of the descriptor', () => {
    const original = world.descriptor as { seed?: string } | null;
    const shown = sent.descriptor as { seed?: string } | null;
    if (original?.seed) {
      expect(shown?.seed).toBe(cosmeticSeedFor(original.seed));
      expect(shown?.seed).not.toBe(original.seed);
    }
    expect({ ...shown, seed: undefined }).toEqual({ ...original, seed: undefined });
  });

  it('is stable for one map and differs between maps', () => {
    const again = projectWorldForClient(serializeWorld(world), 'PLAYER');
    const other = projectWorldForClient(
      serializeWorld(
        createServerWorld('cave', 'map-2', 'expedition-secret', 'hero-1', NO_GEAR, testGame()),
      ),
      'PLAYER',
    );
    expect(again.worldSeed).toBe(sent.worldSeed);
    expect(other.worldSeed).not.toBe(sent.worldSeed);
  });
});

describe('REQ-WB-0A the client board projection', () => {
  it.each(['camping', 'silesia', 'cave'] as const)('parses the %s projection', (locationKey) => {
    const world = createServerWorld(
      locationKey,
      'schema-board',
      'seed',
      'hero',
      NO_GEAR,
      testGame(),
    );
    const snapshot = projectWorldForClient(serializeWorld(world), 'PLAYER');

    expect(clientWorldSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    expect(snapshot.boardId).toBe(world.mapId);
    expect(JSON.stringify(snapshot)).not.toMatch(
      /"(config|fogPolicy|movementBlocked|resourceSpawner|pendingAction|tileKey|secretPathNumber|battle)":/,
    );
  });

  it('sends exactly two keys on a hidden cell', () => {
    const world = createServerWorld('silesia', 'schema-fog', 'seed', 'hero', NO_GEAR, testGame());
    const snapshot = projectWorldForClient(serializeWorld(world), 'PLAYER');

    expect(Object.keys(snapshot.cells.find(({ kind }) => kind === 'hidden')!).sort()).toEqual([
      'coordinates',
      'kind',
    ]);
  });

  it('sends exactly six keys on a revealed cell', () => {
    const world = createServerWorld(
      'camping',
      'schema-revealed',
      'seed',
      'hero',
      NO_GEAR,
      testGame(),
    );
    const snapshot = projectWorldForClient(serializeWorld(world), 'PLAYER');

    expect(Object.keys(snapshot.cells.find(({ kind }) => kind === 'revealed')!).sort()).toEqual([
      'background',
      'cellType',
      'coordinates',
      'kind',
      'mapConnector',
      'regionId',
    ]);
  });
});

describe('REQ-WB-0A-FIX the strict snapshot contract', () => {
  function camp() {
    return serializeWorld(
      createServerWorld('camping', 'schema-camp', 'seed', 'hero', NO_GEAR, testGame()),
    );
  }

  it('REQ-WB-0A-FIX rejects a top-level config field', () => {
    const snapshot = projectWorldForClient(camp(), 'PLAYER');

    expect(() => clientWorldSnapshotSchema.parse({ ...snapshot, config: [] })).toThrow();
  });

  it('REQ-WB-0A-FIX rejects an extra field inside cell coordinates', () => {
    const snapshot = projectWorldForClient(camp(), 'PLAYER');
    const [cell] = snapshot.cells;
    const coordinates = { ...cell.coordinates, extra: true };

    expect(() =>
      clientWorldSnapshotSchema.parse({ ...snapshot, cells: [{ ...cell, coordinates }] }),
    ).toThrow();
  });

  it('REQ-WB-0A-FIX rejects delveRoster in public recipe parameters', () => {
    const snapshot = projectWorldForClient(camp(), 'PLAYER');
    const descriptor = {
      kind: 'RECIPE',
      recipeId: 'recipe',
      version: 1,
      seed: cosmeticSeedFor('seed'),
      params: { tier: 1, delveRoster: {} },
      attempt: 1,
    };

    expect(() => clientWorldSnapshotSchema.parse({ ...snapshot, descriptor })).toThrow();
  });

  it('REQ-WB-0A-FIX throws a domain error if a revealed cell has no imagePath', () => {
    const world = camp();
    delete world.map.tiles[0].imagePath;

    expect(() => projectWorldForClient(world, 'DEV_WHOLE_BOARD')).toThrow(InvalidClientCellError);
  });

  it('REQ-WB-0A-FIX throws a domain error if a cell has no coordinates', () => {
    const world = camp();
    delete world.map.tiles[0].coordinates;

    expect(() => projectWorldForClient(world, 'PLAYER')).toThrow(InvalidClientCellError);
  });
});

it('REQ-WB-0B builds the same cell in the snapshot and reveal with no region or connector', () => {
  const world = createServerWorld('silesia', 'parity-board', 'seed', 'hero', NO_GEAR, testGame());
  const tile = world.map.tiles[0];
  tile.regionId = undefined;
  tile.exit = undefined;
  tile.isRevealed = false;
  const previouslyHidden = hiddenCellsOf(world.map);
  tile.isRevealed = true;

  const snapshot = projectWorldForClient(serializeWorld(world), 'PLAYER');
  const revealed = revealedCellsOf(world, previouslyHidden, 'PLAYER');

  expect(revealed).toEqual([snapshot.cells[0]]);
  expect(revealed[0]).toMatchObject({ kind: 'revealed', regionId: null, mapConnector: null });
});
