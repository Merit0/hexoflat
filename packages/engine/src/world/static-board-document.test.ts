import { freeNeighbour } from '../chests/chest-test-setup';
import { isExplored } from './exploration-test-setup';
import { heroCellOf } from './hero-presence';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatBoardRow, parseBoardRows } from '../boards/board-rows';
import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';
import { BOARD_TABLE_RULES } from '../content/board-rules.content';
import { staticRecipe } from '../content/boards/recipes/static-recipe';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { canEnter, HERO_ARRIVAL } from './cell-entry';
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
import { deserializeWorldDocument } from './static-board-document';
import type { SavedBoard } from './saved-board';
import { savedBoardOf } from './saved-board-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { productionGame, testGame } from './game-boards-test-setup';
import { boardCellsWithTokens, tokensOnBoard } from './token-commands';
import { createServerWorld, takeHeroAway, teleportHero } from './hero-presence-test-setup';
import { DRAWN_TOKEN_KINDS } from './enabled-token-kinds';
import { stacksToSave, withTokensLaidOut, type DrawnTokenChoice } from './token-layout';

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
    create: () => runBoardPipeline(recipe, { boardId: recipe.id, mapId: 'silesia', seed: '' }),
  };
  vi.spyOn(MapRegistry, 'get').mockImplementation((key) =>
    key === 'silesia' ? redrawn : realGet(key),
  );
}

const tileAt = (world: ServerWorld, at: IHexCoordinates) =>
  world.map.cells.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(at));

interface LoadOptions {
  warnings?: string[];
  stacks?: readonly SavedStack[];
  game?: GameBoards;
}

function load(
  saved: SavedBoard,
  { warnings = [], stacks = [], game = testGame() }: LoadOptions = {},
): ServerWorld {
  return deserializeWorldDocument(
    { ...saved, stacks: [...saved.stacks, ...stacks] },
    {
      sight: NO_GEAR,
      warn: (text) => warnings.push(text),
      game,
    },
  );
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
    const stored = savedBoardOf(old);
    vi.restoreAllMocks();

    const loaded = load(stored);
    expect(tileAt(loaded, SOUTH_EXIT)!.mapConnector).toBe(
      tileAt(createServerWorld('silesia', 'fresh', 'seed', HERO, NO_GEAR, testGame()), SOUTH_EXIT)!
        .mapConnector,
    );
    expect(tileAt(loaded, SOUTH_EXIT)!.mapConnector).toBeDefined();
  });

  it('STATIC-BOARD:state a hero on a cell the new drawing blocks stands on the nearest open cell', () => {
    const stored = savedBoardOf(silesia());
    redrawSilesia([{ at: BESIDE_TREE, symbol: '^' }]);

    const loaded = load(stored);
    const stands = heroCellOf(loaded)!;
    expect(stands).not.toEqual(BESIDE_TREE);
    expect(hexDistance(stands, BESIDE_TREE)).toBe(1);
    expect(canEnter(tileAt(loaded, stands), HERO_ARRIVAL, boardCellsWithTokens(loaded.map))).toBe(
      true,
    );
    expect(isExplored(loaded.map, stands)).toBe(true);
  });
});

describe('REQ-HERO-01 a redrawn static board opened again carries the hero', () => {
  it('REQ-HERO-01 the same hero object stands on the shifted cell and presence follows it', () => {
    const world = silesia();
    const game = GameBoards.ofBoard(world.map);
    const hero = game.tokenById(HERO)!;
    expect(heroTileOn(world.map, HERO)).not.toBeNull();
    const stored: SavedBoard = {
      ...savedBoardOf(world),
      stacks: [{ at: BESIDE_TREE, tokens: [hero] }],
    };
    redrawSilesia([{ at: BESIDE_TREE, symbol: '^' }]);

    const opened = openBoard(
      { kind: 'STORED', ...stored },
      { heroId: HERO, sight: NO_GEAR, game, presence: { mapId: 'silesia-map' } },
    );
    const stands = heroCellOf(opened)!;
    expect(stands).not.toEqual(BESIDE_TREE);
    expect(game.tokenById(HERO)).toBe(hero);
    expect(heroTileOn(opened.map, HERO)!.coordinates).toEqual(stands);
    expect(presenceOn(opened).coordinates).toEqual(stands);
  });
});

describe('REQ-SAVE-30 saved token stacks return to a static board through the croupier', () => {
  const boulder = (id: string) => HexObjectFactory.create(id, HEXOBJECT_KEYS.BOULDER);
  const NOWHERE = { columnIndex: 0, rowIndex: 40 };

  it('REQ-SAVE-30 a stack keeps its order from the bottom token to the top one', () => {
    const lower = Object.assign(boulder('lower'), { concealed: true as const });
    const stacks: SavedStack[] = [{ at: SOUTH_EXIT, tokens: [lower, boulder('upper')] }];
    const game = testGame();

    const loaded = load(savedBoardOf(silesia()), { stacks, game });

    expect(game.tokens.stackAt(loaded.map, SOUTH_EXIT).map(({ id }) => id)).toEqual([
      'lower',
      'upper',
    ]);
  });

  it('REQ-SAVE-30 a stack on a cell the unchanged drawing lacks is a damaged save', () => {
    const stacks: SavedStack[] = [{ at: NOWHERE, tokens: [boulder('lost')] }];

    expect(() => load(savedBoardOf(silesia()), { stacks })).toThrow(SaveDocumentInvalidError);
  });

  it('REQ-BOARD-016 an explored cell the unchanged drawing lacks is a damaged save', () => {
    const stored = savedBoardOf(silesia());

    expect(() => load({ ...stored, explored: ['0:40'] })).toThrow(SaveDocumentInvalidError);
  });

  it('REQ-SAVE-30 a stack on a cell a newer drawing lost is dropped with a warning', () => {
    const stored = savedBoardOf(silesia());
    redrawSilesia([{ at: SOUTH_EXIT, symbol: '^' }]);
    const warnings: string[] = [];

    load(stored, { stacks: [{ at: NOWHERE, tokens: [boulder('lost')] }], warnings });

    expect(warnings).toEqual([
      'World silesia-map (silesia) dropped tokens of cell 0:40: not drawn',
    ]);
  });

  it('REQ-SAVE-30 a token of a disabled kind is a damaged save, never a silent loss', () => {
    const stacks: SavedStack[] = [{ at: BESIDE_TREE, tokens: [boulder('boulder')] }];

    expect(() => load(savedBoardOf(silesia()), { stacks, game: productionGame() })).toThrow(
      SaveDocumentInvalidError,
    );
  });

  it('REQ-SAVE-30 a redrawn board moves the hero off a cell that a saved token blocks', () => {
    const stored = savedBoardOf(silesia());
    redrawSilesia([{ at: SOUTH_EXIT, symbol: '^' }]);

    const loaded = load(stored, {
      stacks: [{ at: BESIDE_TREE, tokens: [boulder('boulder')] }],
    });

    expect(hexDistance(heroCellOf(loaded)!, BESIDE_TREE)).toBe(1);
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
    const stored = savedBoardOf(silesia());
    expect(staleWorldOf(stored.document)).toBeNull();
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
      const spot = freeNeighbour(target, target.returnHex!);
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

const TREE = { columnIndex: 5, rowIndex: 5 };
const BOULDER = { columnIndex: 10, rowIndex: 2 };
const TREE_AMONG_TREES = { columnIndex: 6, rowIndex: 10 };
const MOUNTAIN = { columnIndex: 5, rowIndex: 2 };
const drawnKinds = DRAWN_TOKEN_KINDS as Set<string>;

function savedAt(at: IHexCoordinates): SavedBoard {
  const world = silesia();
  teleportHero(world, at);
  return savedBoardOf(world);
}

function savedWithout(returnHex: IHexCoordinates): SavedBoard {
  const world = silesia();
  takeHeroAway(world);
  world.returnHex = returnHex;
  return savedBoardOf(world);
}

const reopened = (
  saved: SavedBoard,
  options: LoadOptions = {},
  choice: DrawnTokenChoice = 'DRAWN',
) => withTokensLaidOut(load(saved, options), choice);

const savedAgain = (world: ServerWorld): SavedBoard => ({
  ...savedBoardOf(world),
  stacks: structuredClone(stacksToSave(world)),
});

const stackOn = ({ map }: ServerWorld, at: IHexCoordinates) =>
  GameBoards.ofBoard(map)
    .tokens.stackAt(map, at)
    .map(({ id, hexobjectKey }) => ({ id, kind: hexobjectKey }));

function openCellsBesidesHero(world: ServerWorld): IHexCoordinates[] {
  const board = boardCellsWithTokens(world.map);
  const hero = heroTileOn(world.map, HERO);
  return board.cells
    .filter((cell) => cell === hero || canEnter(cell, HERO_ARRIVAL, board))
    .map(({ coordinates }) => coordinates);
}

const savedBoulder = (at: IHexCoordinates): SavedStack => ({
  at,
  tokens: [HexObjectFactory.create(`boulder-${coordinateKey(at)}`, HEXOBJECT_KEYS.BOULDER)],
});

describe('REQ-TF a saved hero whose cell the drawn tokens now block', () => {
  it.each([
    { kind: 'tree', at: TREE, choice: 'DRAWN' },
    { kind: 'tree', at: TREE, choice: 'REPLACEMENT' },
    { kind: 'boulder', at: BOULDER, choice: 'DRAWN' },
    { kind: 'boulder', at: BOULDER, choice: 'REPLACEMENT' },
  ] as const)(
    'REQ-TF-001 REQ-TF-002 with $choice the $kind keeps its cell and the hero stands beside it',
    ({ kind, at, choice }) => {
      const world = reopened(savedAt(at), {}, choice);

      expect(stackOn(world, at)).toEqual([{ id: `silesia-map:${coordinateKey(at)}`, kind }]);
      expect(hexDistance(heroCellOf(world)!, at)).toBe(1);
      expect(isExplored(world.map, heroCellOf(world)!)).toBe(true);
    },
  );

  it('REQ-TF-004 of equally near cells the hero takes the lowest row, then the lowest column', () => {
    const world = reopened(savedAt(TREE));
    const near = openCellsBesidesHero(world)
      .filter((at) => hexDistance(at, TREE) === 1)
      .map(coordinateKey);

    expect(near.length).toBeGreaterThan(1);
    expect(coordinateKey(heroCellOf(world)!)).toBe('5:4');
  });

  it('REQ-TF-003 a hero among blocked cells takes the nearest open cell behind them', () => {
    const world = reopened(savedAt(TREE_AMONG_TREES));
    const distances = openCellsBesidesHero(world).map((at) => hexDistance(at, TREE_AMONG_TREES));

    expect(Math.min(...distances)).toBe(2);
    expect(hexDistance(heroCellOf(world)!, TREE_AMONG_TREES)).toBe(2);
  });

  it('REQ-TF-003 a redrawn cell among drawn trees sends the hero to the nearest open cell', () => {
    const at = { columnIndex: 5, rowIndex: 7 };
    const saved = savedAt(at);
    redrawSilesia([{ at, symbol: '^' }]);

    expect(coordinateKey(heroCellOf(reopened(saved))!)).toBe('4:7');
  });

  it('REQ-TF-003 the return cell of an absent hero moves out from among blocked cells', () => {
    const { returnHex } = reopened(savedWithout(TREE_AMONG_TREES));

    expect(hexDistance(returnHex!, TREE_AMONG_TREES)).toBe(2);
  });
});

describe('REQ-TF-005 a saved hero on a legal cell', () => {
  afterEach(() => {
    drawnKinds.delete('mountain');
  });

  it('REQ-TF-005 a hero on a legal cell keeps it and reveals nothing more', () => {
    const saved = savedAt(BESIDE_TREE);

    const world = reopened(saved);

    expect(heroCellOf(world)).toEqual(BESIDE_TREE);
    expect(savedBoardOf(world).explored).toEqual(saved.explored);
  });

  it('REQ-TF-005 a hero shares a cell with a drawn token that lets actors stand', () => {
    drawnKinds.add('mountain');
    const create = HexObjectFactory.create.bind(HexObjectFactory);
    vi.spyOn(HexObjectFactory, 'create').mockImplementation((id, key, overrides) =>
      create(id, key === HEXOBJECT_KEYS.MOUNTAIN ? HEXOBJECT_KEYS.GRAVE : key, overrides),
    );

    const world = reopened(savedAt(MOUNTAIN));

    expect(heroCellOf(world)).toEqual(MOUNTAIN);
    expect(stackOn(world, MOUNTAIN).map(({ kind }) => kind)).toEqual(['hero', 'grave']);
  });

  it('REQ-TF-005 a hero keeps a cell with a saved token that lets actors stand', () => {
    const grave = HexObjectFactory.create('grave', HEXOBJECT_KEYS.GRAVE);

    const world = reopened(savedAt(BESIDE_TREE), {
      stacks: [{ at: BESIDE_TREE, tokens: [grave] }],
    });

    expect(stackOn(world, BESIDE_TREE).map(({ kind }) => kind)).toEqual(['hero', 'grave']);
  });
});

describe('REQ-TF a restore that moves the hero stays safe', () => {
  it('REQ-TF-006 REQ-TF-010 one hero token and no token event come out of the move', () => {
    const game = testGame();

    const { map } = reopened(savedAt(TREE), { game });

    const untouched = reopened(savedAt(BESIDE_TREE));
    const ids = (board: ServerWorld['map']) =>
      tokensOnBoard(board)
        .map(({ id }) => id)
        .sort();
    expect(ids(map)).toEqual(ids(untouched.map));
    expect(new Set(ids(map)).size).toBe(ids(map).length);
    expect(ids(map).filter((id) => id === HERO)).toHaveLength(1);
    expect(game.tokenEvents.peek()).toEqual([]);
  });

  it('REQ-TF-007 the same save gives the same cell and a new save keeps it', () => {
    const saved = savedAt(TREE);
    const first = reopened(structuredClone(saved));
    const second = reopened(structuredClone(saved));

    const third = reopened(savedAgain(first));

    expect(heroCellOf(second)).toEqual(heroCellOf(first));
    expect(savedAgain(second)).toEqual(savedAgain(first));
    expect(savedAgain(third)).toEqual(savedAgain(first));
  });

  it('REQ-TF-008 without an open cell the save is refused', () => {
    const stacks = openCellsBesidesHero(reopened(savedWithout(BESIDE_TREE))).map(savedBoulder);

    expect(() => reopened(savedAt(TREE), { stacks })).toThrow(SaveDocumentInvalidError);
  });

  it('REQ-TF-008 the hero passes over cells that saved tokens block', () => {
    const stacks = [savedBoulder({ columnIndex: 5, rowIndex: 4 })];

    const world = reopened(savedAt(TREE), { stacks });

    expect(coordinateKey(heroCellOf(world)!)).toBe('6:4');
  });

  it.each([
    { cell: 'an ordinary cell', at: BESIDE_TREE },
    { cell: 'the cell of a drawn tree', at: TREE },
  ])('REQ-TF-009 a hero saved with a boulder on $cell is a damaged save', ({ at }) => {
    expect(() => reopened(savedAt(at), { stacks: [savedBoulder(at)] })).toThrow(
      SaveDocumentInvalidError,
    );
  });
});
