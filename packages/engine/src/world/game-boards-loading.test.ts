import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildStaticBoard } from '../boards/build-static-board';
import { assembleHexMapModel } from '../boards/hex-map-assembly';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { SILESIA_WEST_BOARD } from '../content/boards/static/silesia-west';
import { delveProfileOf } from '../content/delves';
import { delveLevelBoard } from '../delves/delve-levels';
import { emptyDelves, openDelve } from '../delves/delve-record';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HexMapBuilder } from '../map/builders/hex-map-builder';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { TokenRegistry } from '../map/models/token-registry';
import HexMapModel, { type ISerializedHexMap } from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { createDelveWorld } from './delve-world';
import { GameBoards, type LoadedBoard } from './game-boards';
import { catalogueBoardSource, openBoard } from './open-board';
import { createServerWorld } from './hero-presence-test-setup';
import { deserializeWorld, serializeWorld } from './server-world';
import { serializeWorldDocument } from './static-board-document';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenAtHex, tokenIdOn, tokenOn, tokenOnBoard, tokensOnBoard } from './token-commands';
import { boardFromJson } from './game-boards';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const SOURCES = ['packages/engine/src', 'apps/web/src', 'apps/api/src'];
const HERO = 'reg-hero';
const SEED = 'reg-seed';
const PROFILE = delveProfileOf('silesia-cave-north');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === 'node_modules' ? [] : sourceFiles(path);
    return /\.(ts|vue)$/.test(entry) ? [path] : [];
  });
}

function placedIds(map: HexMapModel): string[] {
  return map.tiles.flatMap((tile) =>
    [tokenOn(map, tile), tokenOn(map, tile, 'COVERED')].flatMap((object) =>
      object ? [object.id] : [],
    ),
  );
}

function builderBoard(game: GameBoards): LoadedBoard {
  const map = new HexMapBuilder(game).name('reg-builder').width(2).height(1).build();
  putTestToken(map, map.tiles[0], HexObjectFactory.create(map.mintTokenId(), HEXOBJECT_KEYS.TREE));
  return { mapId: 'reg-builder', map };
}

function assembledBoard(game: GameBoards): LoadedBoard {
  const map = assembleHexMapModel({
    boardId: 'reg-assembly',
    tokens: game.tokens,
    boardColumns: 2,
    boardRows: 1,
    background: '',
    cellAt: ({ columnIndex }) =>
      columnIndex === 0
        ? { exists: true, hexobject: { hexobjectKey: HEXOBJECT_KEYS.TREE } }
        : { exists: true },
  });
  return { mapId: 'reg-assembly', map };
}

function jsonBoard(game: GameBoards): LoadedBoard {
  const scratch = new HexMapBuilder(testGame()).name('reg-json').width(2).height(1).build();
  putTestToken(
    scratch,
    scratch.tiles[1],
    HexObjectFactory.create(scratch.mintTokenId(), HEXOBJECT_KEYS.ROCK),
  );
  const json = JSON.parse(JSON.stringify(scratch.toJSON())) as ISerializedHexMap;
  return { mapId: 'reg-json', map: boardFromJson(json, 0, { tokens: game.tokens }) };
}

function pipelineBoard(game: GameBoards): LoadedBoard {
  const { recipe, params } = delveLevelBoard(PROFILE, 'cave');
  const { map } = runBoardPipeline(recipe, { boardId: 'reg-pipeline', seed: SEED, params, game });
  return { mapId: 'reg-pipeline', map };
}

function staticBoard(game: GameBoards): LoadedBoard {
  return { mapId: 'reg-west', map: buildStaticBoard(SILESIA_WEST_BOARD, undefined, game).map };
}

function delveRecord() {
  return openDelve(emptyDelves(), {
    heroId: HERO,
    entranceId: 'silesia.10-3',
    secret: SEED,
    profile: PROFILE,
  }).record;
}

const CREATION_PATHS: [string, (game: GameBoards) => LoadedBoard][] = [
  ['HexMapBuilder', builderBoard],
  ['assembleHexMapModel', assembledBoard],
  ['HexMapModel.fromJSON', jsonBoard],
  ['runBoardPipeline', pipelineBoard],
  ['buildStaticBoard', staticBoard],
  [
    'openBoard STATIC',
    (game) =>
      openBoard(catalogueBoardSource('camping', 'reg-camp', SEED), {
        heroId: HERO,
        sight: NO_GEAR,
        game,
      }),
  ],
  [
    'openBoard RECIPE',
    (game) =>
      openBoard(catalogueBoardSource('cave', 'reg-cave', SEED), {
        heroId: HERO,
        sight: NO_GEAR,
        game,
      }),
  ],
  [
    'openBoard STORED',
    (game) => {
      const saved = createServerWorld('silesia-east', 'reg-east', SEED, HERO, NO_GEAR, testGame());
      const document: unknown = JSON.parse(JSON.stringify(serializeWorldDocument(saved)));
      return openBoard(
        { kind: 'STORED', document, now: 0 },
        { heroId: HERO, sight: NO_GEAR, game },
      );
    },
  ],
  ['createDelveWorld', (game) => createDelveWorld(delveRecord(), HERO, NO_GEAR, game)],
  [
    'deserializeWorld',
    (game) => {
      const saved = createServerWorld(
        'silesia-north',
        'reg-north',
        SEED,
        HERO,
        NO_GEAR,
        testGame(),
      );
      return deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(saved))), 0, game);
    },
  ],
];

describe('REQ-REG-04 a token registry is made only by GameBoards', () => {
  it('REQ-REG-04 new TokenRegistry( appears only in game-boards.ts', () => {
    const makers = SOURCES.flatMap((dir) => sourceFiles(join(REPO, dir)))
      .filter((path) => !path.endsWith('.test.ts'))
      .filter((path) => readFileSync(path, 'utf8').includes('new TokenRegistry('))
      .map((path) => relative(REPO, path));
    expect(makers).toEqual(['packages/engine/src/world/game-boards.ts']);
  });

  it.skip('REQ-REG-04 a board store and a board take the registry as a required argument', () => {
    expect(TokenRegistry.length).toBe(1);
    expect(HexMapModel.length).toBe(1);
  });
});

describe('REQ-REG-05 boards from every creation path share one GameBoards', () => {
  it.skip('REQ-REG-05 every placed token is found by tokenById and placedOn', () => {
    const game = testGame();
    const boards = CREATION_PATHS.map(([name, build]) => ({ name, board: build(game) }));
    let total = 0;
    for (const { name, board } of boards) {
      game.load(board);
      expect(TokenRegistry.of(board.map), name).toBe(game.tokens);
      const ids = placedIds(board.map);
      expect(ids.length, name).toBeGreaterThan(0);
      total += ids.length;
      for (const id of ids) {
        expect(game.tokenById(id), `${name} ${id}`).toBe(tokenOnBoard(board.map, id));
        expect(game.placedOn(id), `${name} ${id}`).toBe(board.mapId);
      }
    }
    expect(game.loaded().sort()).toEqual(boards.map(({ board }) => board.mapId).sort());
    expect(game.tokens.size).toBe(total);
  });

  it.skip.each(CREATION_PATHS)(
    'REQ-REG-05 %s builds into the registry of the given game',
    (_, build) => {
      const game = testGame();
      const { map } = build(game);
      expect(TokenRegistry.of(map)).toBe(game.tokens);
      for (const id of placedIds(map)) expect(game.tokenById(id)).toBe(tokenOnBoard(map, id));
    },
  );

  it.skip('REQ-REG-05 a duplicate id on a second board is refused with TOKEN_ID_TAKEN', () => {
    const game = testGame();
    createServerWorld('camping', 'reg-camp', SEED, HERO, NO_GEAR, game);
    expect(() => createServerWorld('camping', 'reg-camp-2', SEED, HERO, NO_GEAR, game)).toThrow(
      expect.objectContaining({ code: 'TOKEN_ID_TAKEN' }),
    );
    expect(game.loaded()).toEqual(['reg-camp']);
  });

  it.skip('REQ-REG-05 a board opened again under its map id replaces the earlier copy', () => {
    const game = testGame();
    const earlier = createServerWorld('camping', 'reg-camp', SEED, HERO, NO_GEAR, game);
    const later = createServerWorld('camping', 'reg-camp', SEED, HERO, NO_GEAR, game);
    expect(game.loaded()).toEqual(['reg-camp']);
    expect(game.boardOf('reg-camp')).toBe(later.map);
    expect(TokenRegistry.of(earlier.map)).toBeNull();
    for (const id of placedIds(later.map))
      expect(game.tokenById(id)).toBe(tokenOnBoard(later.map, id));
  });
});

describe('REQ-REG-07 an unloaded board keeps only ids', () => {
  it.skip('REQ-REG-07 unload takes every token of the board out of the registry', () => {
    const game = testGame();
    const home = createServerWorld('camping', 'reg-camp', SEED, HERO, NO_GEAR, game);
    const field = createServerWorld('cave', 'reg-cave', SEED, HERO, NO_GEAR, game);
    const homeIds = placedIds(home.map);
    const fieldIds = placedIds(field.map);
    game.unload(home.mapId);
    expect(game.tokens.size).toBe(fieldIds.length);
    for (const id of homeIds) {
      expect(game.tokenById(id)).toBeNull();
      expect(game.placedOn(id)).toBeNull();
      expect(TokenRegistry.of(home.map)?.holds(home.map, id)).toBe(true);
    }
    expect(TokenRegistry.of(home.map)).toBeNull();
  });

  it.skip('REQ-REG-07 every read of an unloaded board throws BOARD_NOT_LOADED', () => {
    const game = testGame();
    const home = createServerWorld('camping', 'reg-camp', SEED, HERO, NO_GEAR, game);
    const tile = home.map.tiles.find((cell) => tokenIdOn(home.map, cell) !== null)!;
    const id = tokenIdOn(home.map, tile)!;
    game.unload(home.mapId);
    const notLoaded = { code: 'BOARD_NOT_LOADED' };
    expect(() => tokenOn(home.map, tile)).toThrow(expect.objectContaining(notLoaded));
    expect(() => tokenOnBoard(home.map, id)).toThrow(expect.objectContaining(notLoaded));
    expect(() => tokenAtHex(home.map, tile.coordinates)).toThrow(
      expect.objectContaining(notLoaded),
    );
    expect(() => home.map.toJSON()).toThrow(expect.objectContaining(notLoaded));
    expect(() => tokensOnBoard(home.map, 'TOP')).toThrow(expect.objectContaining(notLoaded));
    expect(() => {
      putTestToken(home.map, tile, null);
    }).toThrow(expect.objectContaining(notLoaded));
    expect(() => game.load(home)).toThrow(expect.objectContaining(notLoaded));
    expect(tokenIdOn(home.map, tile)).toBe(id);
  });
});
