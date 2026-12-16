import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { formatBoardRow, parseBoardRows } from '../boards/board-rows';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { STATIC_WORLD_FORMAT } from '../boards/static-board-state';
import { BOARD_TABLE_RULES } from '../content/board-rules.content';
import { staticRecipe } from '../content/boards/recipes/static-recipe';
import { EHexActionType } from '../enums/hex-action-type';
import { emptyInventoryState, mintItem } from '../inventory/inventory-state';
import { testItemToken } from '../tokens/item-token-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { canEnter, HERO_ARRIVAL } from '../boards/board-queries';
import { placeReturnPortal } from '../portal/portal-placement';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { MapRegistry, type MapDefinition } from '../registry/world-map-registry';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { staleWorldOf, type ServerWorld } from './server-world';
import { openBoard } from './open-board';
import { GameBoards } from './game-boards';
import { heroTileOn } from './hero-presence-test-setup';
import { presenceOn } from './board-arrival';
import { deserializeWorldDocument, serializeWorldDocument } from './static-board-document';
import { playStaticBoard } from './static-board-test-setup';
import { actWorld, tickWorld } from './world-commands';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { boardCellsWithTokens, tokenIdOn, tokenOn } from './token-commands';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';

const HERO = 'hero-s3';
const TREE = { columnIndex: 5, rowIndex: 5 };
const BESIDE_TREE = { columnIndex: 4, rowIndex: 5 };
const FAR_GROUND = { columnIndex: 3, rowIndex: 8 };
const SOUTH_EXIT = { columnIndex: 8, rowIndex: 16 };

const realGet = MapRegistry.get.bind(MapRegistry);

function redrawSilesia(edits: { at: IHexCoordinates; symbol: string }[]): void {
  const real = realGet('silesia');
  const grid = parseBoardRows(real.staticDrawing!.rows);
  for (const { at, symbol } of edits) grid[at.rowIndex][at.columnIndex] = symbol;
  const drawing = { ...real.staticDrawing!, rows: grid.map(formatBoardRow) };
  const recipe = staticRecipe(drawing, {
    fog: real.recipe.fog,
    entryObject: real.recipe.entryObject,
  });
  const redrawn: MapDefinition = {
    ...real,
    staticDrawing: drawing,
    recipe,
    create: () => runBoardPipeline(recipe, { boardId: recipe.id, seed: '', game: testGame() }),
  };
  vi.spyOn(MapRegistry, 'get').mockImplementation((key) =>
    key === 'silesia' ? redrawn : realGet(key),
  );
}

const tileAt = (world: ServerWorld, at: IHexCoordinates) =>
  world.map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(at));

function save(world: ServerWorld): unknown {
  return JSON.parse(JSON.stringify(serializeWorldDocument(world)));
}

function load(stored: unknown, warnings: string[] = []): ServerWorld {
  return deserializeWorldDocument(stored, {
    now: 62_000,
    sight: NO_GEAR,
    warn: (text) => warnings.push(text),
    game: testGame(),
  });
}

function silesiaWithCutTree(): ServerWorld {
  const world = createServerWorld('silesia', 'silesia-map', 'seed', HERO, NO_GEAR, testGame());
  teleportHero(world, { ...BESIDE_TREE });
  tileAt(world, TREE)!.isRevealed = true;
  const inventory = emptyInventoryState(HERO);
  inventory.equip.weapon = {
    ...mintItem(inventory, HEXOBJECT_KEYS.AXE, 1),
    token: testItemToken(HERO, 'axe', HEXOBJECT_KEYS.AXE)!,
  };
  const run = {
    world,
    progress: emptyProgressState(HERO),
    inventory,
    heroId: HERO,
    now: 1_000,
  };
  const started = actWorld(run, {
    heroId: HERO,
    coordinates: TREE,
    actionType: EHexActionType.CUT,
    toolKey: HEXOBJECT_KEYS.AXE,
    now: 1_000,
  });
  if (!started.ok) throw new Error(started.code);
  const finished = tickWorld({ ...run, ...started, now: 61_000 });
  if (!finished.ok) throw new Error(finished.code);
  expect(tokenOn(finished.world.map, tileAt(finished.world, TREE)!)).toBeNull();
  return finished.world;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('STATIC-BOARD:state the saved document of a static board', () => {
  it.skip('STATIC-BOARD:state stores only the player state, not the map', () => {
    const stored = save(silesiaWithCutTree()) as Record<string, unknown>;
    expect(stored).not.toHaveProperty('map');
    expect(stored).not.toHaveProperty('contentVersion');
    expect(stored).toMatchObject({ format: 'static-board-field', locationKey: 'silesia' });
    const board = stored.board as { tokens: unknown[]; removed: Record<string, string> };
    expect(board.removed).toEqual({ 'silesia:5:5': 'tree' });
    expect(board.tokens).toEqual([]);
    expect(JSON.stringify(stored).length).toBeLessThan(6_000);
  });

  it.skip('STATIC-BOARD:state gives drawn tokens the board and cell as their id', () => {
    const world = createServerWorld('silesia', 'silesia-map', 'seed', HERO, NO_GEAR, testGame());
    expect(tokenOn(world.map, tileAt(world, TREE)!)!.id).toBe('silesia:5:5');
  });

  it.skip('STATIC-BOARD:state a tree stays cut after loading with the same drawing hash and prefix', () => {
    const world = silesiaWithCutTree();
    const stored = serializeWorldDocument(world);
    if (stored.format !== STATIC_WORLD_FORMAT) throw new Error('Expected a static board');
    expect(legacyBoard(stored).removed).toEqual({ 'silesia:5:5': 'tree' });

    const warnings: string[] = [];
    const loaded = load(JSON.parse(JSON.stringify(stored)), warnings);
    expect(warnings).toEqual([]);
    expect(loaded.descriptor).toMatchObject({ drawingHash: stored.board.schemaVersion });
    expect(tokenOn(loaded.map, tileAt(loaded, TREE)!)).toBeNull();
    expect(serializeWorldDocument(loaded)).toMatchObject({
      board: { schemaVersion: stored.board.schemaVersion, removed: legacyBoard(stored).removed },
    });
  });

  it.skip.each([false, true])(
    'STATIC-BOARD:state rejects a removal with an unknown prefix (drawing changed: %s)',
    (drawingChanged) => {
      const stored = serializeWorldDocument(silesiaWithCutTree());
      if (stored.format !== STATIC_WORLD_FORMAT) throw new Error('Expected a static board');
      legacyBoard(stored).removed = { 'silesia-map:5:5': 'tree' };
      if (drawingChanged) redrawSilesia([{ at: FAR_GROUND, symbol: 'A' }]);

      const warnings: string[] = [];
      expect(() => load(stored, warnings)).toThrow(
        expect.objectContaining({ code: 'SAVE_FORMAT_UNSUPPORTED' }),
      );
      expect(warnings).toEqual([]);
    },
  );

  it.skip('STATIC-BOARD:state rejects a change to a drawn token with an unknown prefix', () => {
    const world = createServerWorld('silesia', 'silesia-map', 'seed', HERO, NO_GEAR, testGame());
    const tree = tokenOn(world.map, tileAt(world, TREE)!)!;
    const stored = serializeWorldDocument(world);
    if (stored.format !== STATIC_WORLD_FORMAT) throw new Error('Expected a static board');
    legacyBoard(stored).tokens = [
      { id: 'unknown:5:5', key: tree.hexobjectKey, at: TREE, state: {}, drawn: 'tree' },
    ];

    expect(() => load(stored)).toThrow(
      expect.objectContaining({ code: 'SAVE_FORMAT_UNSUPPORTED' }),
    );
  });

  it.skip('STATIC-BOARD:state keeps a generated board in the full board-field format', () => {
    const cave = createServerWorld('cave', 'cave-map', 'seed', HERO, NO_GEAR, testGame());
    const stored = save(cave);
    expect(stored).toMatchObject({ format: 'board-field', locationKey: 'cave' });
    expect(stored).toHaveProperty('board.cells');
    expect(stored).toHaveProperty('board.tokens');
    expect(stored).not.toHaveProperty('map');
  });
});

describe('STATIC-BOARD:state a drawing edit reaches an old save (M4)', () => {
  it.skip('STATIC-BOARD:state a new exit in the drawing appears in a board saved before it', () => {
    redrawSilesia([{ at: SOUTH_EXIT, symbol: '^' }]);
    const old = silesiaWithCutTree();
    expect(tileAt(old, SOUTH_EXIT)?.exit).toBeUndefined();
    const stored = save(old);
    vi.restoreAllMocks();

    const loaded = load(stored);
    expect(tileAt(loaded, SOUTH_EXIT)!.exit).toBe(
      tileAt(createServerWorld('silesia', 'fresh', 'seed', HERO, NO_GEAR, testGame()), SOUTH_EXIT)!
        .exit,
    );
    expect(tileAt(loaded, SOUTH_EXIT)!.exit).toBeDefined();
    expect(tokenOn(loaded.map, tileAt(loaded, TREE)!)).toBeNull();
  });

  it.skip('STATIC-BOARD:state a cut tree stays cut after an unrelated drawing edit', () => {
    const played = silesiaWithCutTree();
    const timer = structuredClone(tileAt(played, TREE)!.resourceSpawner);
    const stored = save(played);
    redrawSilesia([{ at: FAR_GROUND, symbol: 'A' }]);

    const warnings: string[] = [];
    const loaded = load(stored, warnings);
    expect(warnings).toEqual([]);
    expect(tokenOn(loaded.map, tileAt(loaded, TREE)!)).toBeNull();
    expect(tileAt(loaded, TREE)!.resourceSpawner).toEqual(timer);
    expect(tokenOn(loaded.map, tileAt(loaded, FAR_GROUND)!)?.hexobjectKey).toBe(
      HEXOBJECT_KEYS.TREE,
    );
    expect(loaded.heroCoordinates).toEqual(BESIDE_TREE);
  });

  it.skip('STATIC-BOARD:state a token removed from the drawing drops its entry without an error', () => {
    const stored = save(silesiaWithCutTree());
    redrawSilesia([{ at: TREE, symbol: '.' }]);

    const warnings: string[] = [];
    const loaded = load(stored, warnings);
    expect(warnings).toEqual([
      'World silesia-map (silesia) dropped token silesia:5:5: no longer drawn',
      'World silesia-map (silesia) dropped cell 5:5: the regrowth timer belongs to a token that is no longer drawn',
    ]);
    expect(tokenOn(loaded.map, tileAt(loaded, TREE)!)).toBeNull();
    expect(tileAt(loaded, TREE)!.resourceSpawner).toBeNull();
  });

  it.skip('STATIC-BOARD:state a hero on a cell the new drawing blocks stands on the nearest open cell', () => {
    const stored = save(silesiaWithCutTree());
    redrawSilesia([{ at: BESIDE_TREE, symbol: 'K' }]);

    const loaded = load(stored);
    const stands = loaded.heroCoordinates!;
    expect(stands).not.toEqual(BESIDE_TREE);
    expect(hexDistance(stands, BESIDE_TREE)).toBe(1);
    expect(canEnter(tileAt(loaded, stands), HERO_ARRIVAL, boardCellsWithTokens(loaded.map))).toBe(
      true,
    );
    expect(tileAt(loaded, stands)!.isRevealed).toBe(true);
  });
});

describe('REQ-HERO-01 a redrawn static board opened again carries the hero', () => {
  it.skip('REQ-HERO-01 the same hero object stands on the shifted cell and presence follows it', () => {
    const world = silesiaWithCutTree();
    const game = GameBoards.ofBoard(world.map);
    const hero = game.tokenById(HERO)!;
    expect(heroTileOn(world.map, HERO)).not.toBeNull();
    const stored = save(world);
    redrawSilesia([{ at: BESIDE_TREE, symbol: 'K' }]);

    const opened = openBoard(
      { kind: 'STORED', document: stored, now: 62_000 },
      { heroId: HERO, sight: NO_GEAR, game },
    );
    const stands = opened.heroCoordinates!;
    expect(stands).not.toEqual(BESIDE_TREE);
    expect(game.tokenById(HERO)).toBe(hero);
    expect(heroTileOn(opened.map, HERO)!.coordinates).toEqual(stands);
    expect(presenceOn(opened).coordinates).toEqual(stands);
  });
});

describe('STATIC-BOARD:state table rule', () => {
  it('STATIC-BOARD:state has a table rule', () => {
    expect(BOARD_TABLE_RULES.playerChanges).toBe(
      'Set a drawn board up from its current drawing, then put back what the hero changed on it; drop a change to a token that is no longer drawn, and move a hero whose hex is now blocked to the nearest open hex.',
    );
  });
});

describe('STATIC-BOARD:state content versions (M5)', () => {
  it.skip('STATIC-BOARD:state a static document is never stale for a content version', () => {
    const stored = save(silesiaWithCutTree());
    expect(staleWorldOf(stored)).toBeNull();
    const loaded = load(stored);
    expect(tokenOn(loaded.map, tileAt(loaded, TREE)!)).toBeNull();
  });
});

describe('STATIC-BOARD:state tokens created during play (M6)', () => {
  it('STATIC-BOARD:state two tokens created on the same cell never share an id, also after a reload', () => {
    const world = createServerWorld('silesia', 'silesia-map', 'seed', HERO, NO_GEAR, testGame());
    const spot = world.heroCoordinates!;
    const ids: string[] = [];
    const placeAndRemove = (target: ServerWorld) => {
      expect(placeReturnPortal(target.map, spot)).not.toBeNull();
      const portal = tileAt(target, spot)!;
      ids.push(tokenIdOn(target.map, portal)!);
      putTestToken(target.map, portal, null);
    };
    placeAndRemove(world);
    placeAndRemove(world);
    const loaded = load(save(world));
    placeAndRemove(loaded);
    expect(ids).toEqual(['silesia:t1', 'silesia:t2', 'silesia:t3']);
  });

  it.skip.each(['camping', 'silesia', 'silesia-south'] as const)(
    'STATIC-BOARD:state every token on a played %s has its own id',
    (key) => {
      const { world } = playStaticBoard(key);
      const ids = world.map.tiles.flatMap((tile) => {
        const hexobject = tokenOn(world.map, tile);
        return hexobject ? [hexobject.id] : [];
      });
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.filter((id) => /:t\d+$/.test(id)).length).toBeGreaterThan(0);
    },
  );
});

function legacyBoard(stored: { board: object }): Record<string, unknown> {
  return stored.board as Record<string, unknown>;
}
