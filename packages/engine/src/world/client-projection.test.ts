import { describe, expect, it } from 'vitest';
import {
  InvalidClientCellError,
  projectWorldForClient,
  projectWorldSnapshot,
  revealedCellsOf,
} from './client-projection';
import { clientWorldSnapshotSchema, serializeWorld } from './server-world';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from './game-boards-test-setup';
import { hiddenCellsOf } from './hero-sight-reveal';

describe('REQ-SEED-1 the client snapshot keeps the world seed private', () => {
  it('REQ-SEED-1 rejects a snapshot with a top-level worldSeed', () => {
    const world = createServerWorld(
      'camping',
      'schema-camp',
      'private-seed',
      'hero',
      NO_GEAR,
      testGame(),
    );
    const snapshot = clientWorldSnapshotSchema.parse(
      projectWorldSnapshot(serializeWorld(world), 'PLAYER', []),
    );

    const result = clientWorldSnapshotSchema.safeParse({ ...snapshot, worldSeed: world.worldSeed });

    expect(result).toMatchObject({
      success: false,
      error: { issues: [{ code: 'unrecognized_keys', keys: ['worldSeed'], path: [] }] },
    });
  });

  it('REQ-SEED-1 rejects a seed in a recipe board descriptor', () => {
    const world = createServerWorld(
      'cave',
      'schema-cave',
      'private-seed',
      'hero',
      NO_GEAR,
      testGame(),
    );
    const snapshot = clientWorldSnapshotSchema.parse(
      projectWorldSnapshot(serializeWorld(world), 'PLAYER', []),
    );
    expect(snapshot.descriptor?.kind).toBe('RECIPE');
    const descriptor = { ...snapshot.descriptor, seed: world.worldSeed };

    const result = clientWorldSnapshotSchema.safeParse({ ...snapshot, descriptor });

    expect(result).toMatchObject({
      success: false,
      error: { issues: [{ code: 'unrecognized_keys', keys: ['seed'], path: ['descriptor'] }] },
    });
  });

  it('REQ-SEED-1 omits seed fields and the private seed from a recipe board snapshot', () => {
    const secret = 'private-expedition-seed';
    const world = createServerWorld('cave', 'schema-cave', secret, 'hero', NO_GEAR, testGame());

    const snapshot = projectWorldForClient(serializeWorld(world), 'PLAYER');
    const json = JSON.stringify(snapshot);

    expect(snapshot.descriptor?.kind).toBe('RECIPE');
    expect(json).not.toContain(world.worldSeed);
    expect(json).not.toContain(secret);
    expect(json).not.toMatch(/"(?:worldSeed|seed)":/);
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
    const snapshot = projectWorldSnapshot(serializeWorld(world), 'PLAYER', []);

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
    const snapshot = projectWorldSnapshot(camp(), 'PLAYER', []);

    expect(() => clientWorldSnapshotSchema.parse({ ...snapshot, config: [] })).toThrow();
  });

  it('REQ-WB-0A-FIX rejects an extra field inside cell coordinates', () => {
    const snapshot = projectWorldSnapshot(camp(), 'PLAYER', []);
    const [cell] = snapshot.cells;
    const coordinates = { ...cell.coordinates, extra: true };

    expect(() =>
      clientWorldSnapshotSchema.parse({ ...snapshot, cells: [{ ...cell, coordinates }] }),
    ).toThrow();
  });

  it('REQ-WB-0A-FIX rejects delveRoster in public recipe parameters', () => {
    const snapshot = projectWorldSnapshot(camp(), 'PLAYER', []);
    const descriptor = {
      kind: 'RECIPE',
      recipeId: 'recipe',
      version: 1,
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
  const tile = world.map.cells[0];
  Object.assign(tile, { regionId: undefined });
  Object.assign(tile, { exit: undefined });
  tile.isRevealed = false;
  const previouslyHidden = hiddenCellsOf(world.map);
  tile.isRevealed = true;

  const snapshot = projectWorldForClient(serializeWorld(world), 'PLAYER');
  const revealed = revealedCellsOf(world, previouslyHidden, 'PLAYER');

  expect(revealed).toEqual([snapshot.cells[0]]);
  expect(revealed[0]).toMatchObject({ kind: 'revealed', regionId: null, mapConnector: null });
});

it('REQ-MOVE-36 requires strict reach entries in a world snapshot', () => {
  const world = createServerWorld('camping', 'schema-reach', 'seed', 'hero', NO_GEAR, testGame());
  const board = serializeWorld(world);
  const at = { columnIndex: 2, rowIndex: 1 };
  const entry = { at, via: { columnIndex: 1, rowIndex: 1 }, steps: 1, cost: 0 };
  const snapshot = projectWorldSnapshot(board, 'PLAYER', [entry]);

  expect(clientWorldSnapshotSchema.parse(snapshot).reach).toEqual([entry]);
  expect(clientWorldSnapshotSchema.safeParse(projectWorldForClient(board, 'PLAYER')).success).toBe(
    false,
  );
  expect(
    clientWorldSnapshotSchema.safeParse({ ...snapshot, reach: [{ ...entry, affordable: true }] })
      .success,
  ).toBe(false);
  expect(
    clientWorldSnapshotSchema.safeParse({
      ...snapshot,
      reach: [{ ...entry, via: { ...entry.via, extra: true } }],
    }).success,
  ).toBe(false);
});
