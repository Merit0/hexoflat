import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatBoardRow, parseBoardRows } from '../boards/board-rows';
import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';
import { BOARD_TABLE_RULES } from '../content/board-rules.content';
import { staticRecipe } from '../content/boards/recipes/static-recipe';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { canEnter, HERO_ARRIVAL } from '../boards/board-queries';
import { MapRegistry, type MapDefinition } from '../registry/world-map-registry';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { staleWorldOf, type ServerWorld } from './server-world';
import { openBoard } from './open-board';
import { GameBoards } from './game-boards';
import { SaveDocumentInvalidError } from './save-document-error';
import type { SavedStack } from './restore-placement';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { heroTileOn } from './hero-presence-test-setup';
import { presenceOn } from './board-arrival';
import {
  deserializeWorldDocument,
  serializeWorldDocument,
  staticWorldDocumentSchema,
} from './static-board-document';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { productionGame, testGame } from './game-boards-test-setup';
import { boardCellsWithTokens } from './token-commands';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';

const HERO = 'hero-s3';
const BESIDE_TREE = { columnIndex: 4, rowIndex: 5 };
const SOUTH_EXIT = { columnIndex: 8, rowIndex: 16 };

const realGet = MapRegistry.get.bind(MapRegistry);

function redrawSilesia(edits: { at: IHexCoordinates; symbol: string }[]): void {
  const real = realGet('silesia');
  const grid = parseBoardRows(real.staticDrawing!.rows);
  for (const { at, symbol } of edits) grid[at.rowIndex][at.columnIndex] = symbol;
  const drawing = { ...real.staticDrawing!, rows: grid.map(formatBoardRow) };
  const recipe = staticRecipe(drawing, { fog: real.recipe.fog });
  const redrawn: MapDefinition = {
    ...real,
    staticDrawing: drawing,
    recipe,
    create: () => runBoardPipeline(recipe, { boardId: recipe.id, seed: '' }),
  };
  vi.spyOn(MapRegistry, 'get').mockImplementation((key) =>
    key === 'silesia' ? redrawn : realGet(key),
  );
}

const tileAt = (world: ServerWorld, at: IHexCoordinates) =>
  world.map.cells.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(at));

function save(world: ServerWorld): unknown {
  return JSON.parse(JSON.stringify(serializeWorldDocument(world)));
}

interface LoadOptions {
  warnings?: string[];
  stacks?: readonly SavedStack[];
  game?: GameBoards;
}

function load(
  stored: unknown,
  { warnings = [], stacks = [], game = testGame() }: LoadOptions = {},
): ServerWorld {
  return deserializeWorldDocument(stored, {
    stacks,
    sight: NO_GEAR,
    warn: (text) => warnings.push(text),
    game,
  });
}

function silesia(): ServerWorld {
  const world = createServerWorld('silesia', 'silesia-map', 'seed', HERO, NO_GEAR, testGame());
  teleportHero(world, { ...BESIDE_TREE });
  return world;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('STATIC-BOARD:state a drawing edit reaches an old save (M4)', () => {
  it('STATIC-BOARD:state a new exit in the drawing appears in a board saved before it', () => {
    redrawSilesia([{ at: SOUTH_EXIT, symbol: '^' }]);
    const old = silesia();
    expect(tileAt(old, SOUTH_EXIT)?.mapConnector).toBeUndefined();
    const stored = save(old);
    vi.restoreAllMocks();

    const loaded = load(stored);
    expect(tileAt(loaded, SOUTH_EXIT)!.mapConnector).toBe(
      tileAt(createServerWorld('silesia', 'fresh', 'seed', HERO, NO_GEAR, testGame()), SOUTH_EXIT)!
        .mapConnector,
    );
    expect(tileAt(loaded, SOUTH_EXIT)!.mapConnector).toBeDefined();
  });

  it('STATIC-BOARD:state a hero on a cell the new drawing blocks stands on the nearest open cell', () => {
    const stored = save(silesia());
    redrawSilesia([{ at: BESIDE_TREE, symbol: '^' }]);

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
    const world = silesia();
    const game = GameBoards.ofBoard(world.map);
    const hero = game.tokenById(HERO)!;
    expect(heroTileOn(world.map, HERO)).not.toBeNull();
    const stored = save(world);
    redrawSilesia([{ at: BESIDE_TREE, symbol: '^' }]);

    const opened = openBoard(
      { kind: 'STORED', document: stored },
      { heroId: HERO, sight: NO_GEAR, game },
    );
    const stands = opened.heroCoordinates!;
    expect(stands).not.toEqual(BESIDE_TREE);
    expect(game.tokenById(HERO)).toBe(hero);
    expect(heroTileOn(opened.map, HERO)!.coordinates).toEqual(stands);
    expect(presenceOn(opened).coordinates).toEqual(stands);
  });
});

describe('REQ-SAVE-30 saved token stacks return to a static board through the croupier', () => {
  const rock = (id: string) => HexObjectFactory.create(id, HEXOBJECT_KEYS.ROCK);
  const NOWHERE = { columnIndex: 0, rowIndex: 40 };

  it('REQ-SAVE-30 a stack keeps its order from the bottom token to the top one', () => {
    const lower = Object.assign(rock('lower'), { concealed: true as const });
    const stacks = [{ at: BESIDE_TREE, tokens: [lower, rock('upper')] }];
    const game = testGame();

    const loaded = load(save(silesia()), { stacks, game });

    expect(game.tokens.stackAt(loaded.map, BESIDE_TREE).map(({ id }) => id)).toEqual([
      'lower',
      'upper',
    ]);
  });

  it('REQ-SAVE-30 a stack on a cell the unchanged drawing lacks is a damaged save', () => {
    const stacks = [{ at: NOWHERE, tokens: [rock('lost')] }];

    expect(() => load(save(silesia()), { stacks })).toThrow(SaveDocumentInvalidError);
  });

  it('REQ-BOARD-016 a revealed cell the unchanged drawing lacks is a damaged save', () => {
    const stored = staticWorldDocumentSchema.parse(save(silesia()));
    const board = { ...stored.board, revealed: ['0:40'] };

    expect(() => load({ ...stored, board })).toThrow(SaveDocumentInvalidError);
  });

  it('REQ-SAVE-30 a stack on a cell a newer drawing lost is dropped with a warning', () => {
    const stored = save(silesia());
    redrawSilesia([{ at: SOUTH_EXIT, symbol: '^' }]);
    const warnings: string[] = [];

    load(stored, { stacks: [{ at: NOWHERE, tokens: [rock('lost')] }], warnings });

    expect(warnings).toEqual([
      'World silesia-map (silesia) dropped tokens of cell 0:40: not drawn',
    ]);
  });

  it('REQ-SAVE-30 a token of a disabled kind is a damaged save, never a silent loss', () => {
    const stacks = [{ at: BESIDE_TREE, tokens: [rock('rock')] }];

    expect(() => load(save(silesia()), { stacks, game: productionGame() })).toThrow(
      SaveDocumentInvalidError,
    );
  });

  it('REQ-SAVE-30 a redrawn board moves the hero off a cell that a saved token blocks', () => {
    const stored = save(silesia());
    redrawSilesia([{ at: SOUTH_EXIT, symbol: '^' }]);

    const loaded = load(stored, { stacks: [{ at: BESIDE_TREE, tokens: [rock('rock')] }] });

    expect(hexDistance(loaded.heroCoordinates!, BESIDE_TREE)).toBe(1);
  });
});

describe('REQ-BOARD-012 redrawn board table rule', () => {
  it('REQ-BOARD-012 has a table rule', () => {
    expect(BOARD_TABLE_RULES.redrawn).toBe(
      'When a drawn board is redrawn, set it up again from the new drawing on the next visit; the hero keeps their hex if it is still open ground.',
    );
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
  it('STATIC-BOARD:state a static document is never stale for a content version', () => {
    const stored = save(silesia());
    expect(staleWorldOf(stored)).toBeNull();
    expect(load(stored).map.id).toBe('silesia-map');
  });
});

describe('STATIC-BOARD:state tokens created during play (M6)', () => {
  it('STATIC-BOARD:state two boards share the token sequence of their game', () => {
    const game = testGame();
    const world = createServerWorld('silesia', 'silesia-map', 'seed', HERO, NO_GEAR, game);
    const camp = createServerWorld('camping', 'camp-map', 'seed', HERO, NO_GEAR, game);
    const ids: string[] = [];
    const placeAndRemove = (target: ServerWorld) => {
      const spot = target.heroCoordinates!;
      const { croupier } = GameBoards.ofBoard(target.map);
      const placed = croupier.placeNewToken(target.map, spot, (id) =>
        HexObjectFactory.create(id, HEXOBJECT_KEYS.HOMELAND_GATE),
      );
      if (placed.kind === 'REFUSED') throw new Error('REFUSED');
      ids.push(placed.token.id);
      croupier.removeToken(target.map, placed.token.id);
    };
    placeAndRemove(world);
    placeAndRemove(camp);
    placeAndRemove(world);
    expect(ids).toEqual(['play:t1', 'play:t2', 'play:t3']);
  });
});
