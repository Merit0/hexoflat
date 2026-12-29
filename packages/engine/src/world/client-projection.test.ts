import { hideCells, exploreCells } from './exploration-test-setup';
import { describe, expect, it } from 'vitest';
import {
  InvalidClientCellError,
  projectWorldForClient,
  projectWorldSnapshot,
  revealedCellsOf,
  revealedTokensOf,
} from './client-projection';
import { clientWorldSnapshotSchema } from './server-world';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { withTokensLaidOut } from './token-layout';
import { emptyInventoryState, mintItem } from '../inventory/inventory-state';
import {
  coverTestToken,
  placeNewTestToken,
  productionGame,
  testGame,
} from './game-boards-test-setup';
import { heroCellOf } from './hero-presence';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { coordinateKey } from '../utils/hex-utils';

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
    const snapshot = clientWorldSnapshotSchema.parse(projectWorldSnapshot(world, 'PLAYER', []));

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
    const snapshot = clientWorldSnapshotSchema.parse(projectWorldSnapshot(world, 'PLAYER', []));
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

    const snapshot = projectWorldForClient(world, 'PLAYER');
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
    const snapshot = projectWorldSnapshot(world, 'PLAYER', []);

    expect(clientWorldSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    expect(snapshot.boardId).toBe(world.map.id);
    expect(JSON.stringify(snapshot)).not.toMatch(/"(config|fogPolicy|pendingAction|battle)":/);
  });

  it('sends exactly two keys on a hidden cell', () => {
    const world = createServerWorld('silesia', 'schema-fog', 'seed', 'hero', NO_GEAR, testGame());
    const snapshot = projectWorldForClient(world, 'PLAYER');

    expect(Object.keys(snapshot.cells.find(({ kind }) => kind === 'hidden')!).sort()).toEqual([
      'coordinates',
      'kind',
    ]);
  });

  it('sends exactly five keys on a revealed cell', () => {
    const world = createServerWorld(
      'camping',
      'schema-revealed',
      'seed',
      'hero',
      NO_GEAR,
      testGame(),
    );
    const snapshot = projectWorldForClient(world, 'PLAYER');

    expect(Object.keys(snapshot.cells.find(({ kind }) => kind === 'revealed')!).sort()).toEqual([
      'background',
      'cellType',
      'coordinates',
      'kind',
      'mapConnector',
    ]);
  });
});

describe('REQ-WB-0A-FIX the strict snapshot contract', () => {
  function camp() {
    return createServerWorld('camping', 'schema-camp', 'seed', 'hero', NO_GEAR, testGame());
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

  it('REQ-WB-0A-FIX throws a domain error if the board has no background', () => {
    const world = camp();
    world.background = '';

    expect(() => projectWorldForClient(world, 'DEV_WHOLE_BOARD')).toThrow(InvalidClientCellError);
  });
});

it('REQ-WB-0B builds the same cell in the snapshot and reveal with no connector', () => {
  const world = createServerWorld('silesia', 'parity-board', 'seed', 'hero', NO_GEAR, testGame());
  const tile = world.map.cells[0];
  hideCells(world.map, tile.coordinates);
  exploreCells(world.map, tile.coordinates);

  const snapshot = projectWorldForClient(world, 'PLAYER');
  const revealed = revealedCellsOf(world, [tile.coordinates], 'PLAYER');

  expect(revealed).toEqual([snapshot.cells[0]]);
  expect(revealed[0]).toMatchObject({ kind: 'revealed', mapConnector: null });
});

it('REQ-MOVE-36 requires strict reach entries in a world snapshot', () => {
  const world = createServerWorld('camping', 'schema-reach', 'seed', 'hero', NO_GEAR, testGame());
  const at = { columnIndex: 2, rowIndex: 1 };
  const entry = { at, via: { columnIndex: 1, rowIndex: 1 }, steps: 1, cost: 0 };
  const snapshot = projectWorldSnapshot(world, 'PLAYER', [entry]);

  expect(clientWorldSnapshotSchema.parse(snapshot).reach).toEqual([entry]);
  expect(clientWorldSnapshotSchema.safeParse(projectWorldForClient(world, 'PLAYER')).success).toBe(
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

it('REQ-TOOL-02 accepts an empty tool list and refuses a snapshot without one', () => {
  const world = createServerWorld('camping', 'schema-tools', 'seed', 'hero', NO_GEAR, testGame());
  const { tools, ...withoutTools } = projectWorldSnapshot(world, 'PLAYER', []);

  expect(tools).toEqual([
    { id: 'hero:hand:weapon', kind: 'hand', slot: 'weapon' },
    { id: 'hero:hand:shield', kind: 'hand', slot: 'shield' },
  ]);
  expect(clientWorldSnapshotSchema.parse({ ...withoutTools, tools: [] }).tools).toEqual([]);
  expect(clientWorldSnapshotSchema.safeParse(withoutTools)).toMatchObject({
    success: false,
    error: { issues: [{ code: 'invalid_type', path: ['tools'] }] },
  });
});

it('REQ-TOOL-61 the hands of one hero keep their ids in every snapshot', () => {
  const handIdsOn = (location: 'camping' | 'silesia', heroId: string) => {
    const world = createServerWorld(location, location, 'seed', heroId, NO_GEAR, testGame());
    return projectWorldSnapshot(world, 'PLAYER', []).tools.map(({ id }) => id);
  };
  const first = handIdsOn('camping', 'hero-1');

  expect(new Set(first).size).toBe(2);
  expect(handIdsOn('camping', 'hero-1')).toEqual(first);
  expect(handIdsOn('silesia', 'hero-1')).toEqual(first);
  expect(handIdsOn('camping', 'hero-2')).not.toEqual(first);
});

describe('the token views of a snapshot', () => {
  const silesia = () =>
    createServerWorld('silesia', 'token-view', 'seed', 'hero-1', NO_GEAR, testGame());

  it('sends the hero as one token on the cell Placement holds', () => {
    const world = silesia();

    expect(projectWorldForClient(world, 'PLAYER').tokens).toEqual([
      { id: 'hero-1', kind: 'hero', coordinates: heroCellOf(world) },
    ]);
  });

  it('sends no token of a hidden cell to the player', () => {
    const world = silesia();
    const { cells } = projectWorldForClient(world, 'PLAYER');
    const { coordinates } = cells.find(({ kind }) => kind === 'hidden')!;
    const { id } = placeNewTestToken(world.map, world.map.tileAt(coordinates)!, 'tree');

    expect(projectWorldForClient(world, 'PLAYER').tokens).toHaveLength(1);
    expect(projectWorldForClient(world, 'DEV_WHOLE_BOARD').tokens).toContainEqual({
      id,
      kind: 'tree',
      coordinates,
      face: 'FRONT',
    });
  });

  it('never sends a concealed token of a revealed cell', () => {
    const world = silesia();
    const { cells, tokens } = projectWorldForClient(world, 'PLAYER');
    const { coordinates } = cells.find(
      (cell) =>
        cell.kind === 'revealed' &&
        coordinateKey(cell.coordinates) !== coordinateKey(tokens[0].coordinates),
    )!;
    const secret = HexObjectFactory.create('secret-1', 'tree');
    coverTestToken(world.map, world.map.tileAt(coordinates)!, secret);

    expect(projectWorldForClient(world, 'PLAYER').tokens).toEqual(tokens);
  });
});

describe('REQ-CAVE-006 a reveal returns the tokens of the revealed cells', () => {
  const ENTRANCE = { columnIndex: 10, rowIndex: 3 };
  const BARE = emptyInventoryState('hero').equip;
  const silesia = () => {
    const game = productionGame();
    const world = createServerWorld('silesia', 'reveal', 'seed', 'hero', NO_GEAR, game);
    exploreCells(world.map, ENTRANCE);
    return withTokensLaidOut(world, 'DRAWN');
  };

  it('REQ-CAVE-006 the entrance comes with the options of the snapshot', () => {
    const world = silesia();

    const tokens = revealedTokensOf(world, [ENTRANCE], 'PLAYER', BARE);

    const served = projectWorldSnapshot(world, 'PLAYER', [], BARE).tokens;
    expect(tokens).toEqual(served.filter(({ kind }) => kind === 'cave-entrance'));
    expect(tokens).toMatchObject([
      { id: 'reveal:10:3', options: [{ action: 'ENTER' }, { action: 'ENTER' }] },
    ]);
  });

  it('REQ-CAVE-006 a covered hand gets no option', () => {
    const inventory = emptyInventoryState('hero');
    inventory.equip.weapon = mintItem(inventory, 'axe', 1);

    const [entrance] = revealedTokensOf(silesia(), [ENTRANCE], 'PLAYER', inventory.equip);

    expect(entrance.options).toEqual([{ toolId: 'hero:hand:shield', action: 'ENTER' }]);
  });

  it('REQ-CAVE-006 a token under fog is not returned', () => {
    const world = silesia();
    hideCells(world.map, ENTRANCE);

    expect(revealedTokensOf(world, [ENTRANCE], 'PLAYER', BARE)).toEqual([]);
  });

  it('REQ-CAVE-006 a token of a cell that was not revealed now is not returned', () => {
    const other = { columnIndex: 9, rowIndex: 3 };

    expect(revealedTokensOf(silesia(), [other], 'PLAYER', BARE)).toEqual([]);
  });
});
