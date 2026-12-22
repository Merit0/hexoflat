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
import { testBoard, placeNewTestToken, putTestToken, testGame } from './game-boards-test-setup';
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

function placeRock(map: HexMapModel) {
  const free = map.cells.find((tile) => tokenIdOn(map, tile) === null)!;
  return placeNewTestToken(map, free, HEXOBJECT_KEYS.ROCK);
}

function builderBoard(game: GameBoards): LoadedBoard {
  const map = testBoard({ id: 'reg-builder', width: 2, height: 1 }, game);
  placeNewTestToken(map, map.cells[0], HEXOBJECT_KEYS.TREE);
  return { mapId: 'reg-builder', map };
}

function assembledBoard(game: GameBoards): LoadedBoard {
  const map = assembleHexMapModel({
    boardId: 'reg-assembly',
    mapId: 'reg-assembly',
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
  const scratch = testBoard({ id: 'reg-json', width: 2, height: 1 });
  placeNewTestToken(scratch, scratch.cells[1], HEXOBJECT_KEYS.ROCK);
  const json = JSON.parse(JSON.stringify(scratch.toJSON())) as ISerializedHexMap;
  return { mapId: 'reg-json', map: boardFromJson(json, scratch, { tokens: game.tokens }) };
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
  ['HexMapModel', builderBoard],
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
      return openBoard({ kind: 'STORED', document }, { heroId: HERO, sight: NO_GEAR, game });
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
      return deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(saved))), game);
    },
  ],
];

describe('REQ-REG-04 a token registry is made only by the croupier', () => {
  it('REQ-REG-04 a TokenRegistry is made or extended only in croupier.ts', () => {
    const makers = SOURCES.flatMap((dir) => sourceFiles(join(REPO, dir)))
      .filter((path) => !path.endsWith('.test.ts'))
      .filter((path) =>
        /new (Token|Croupier)Registry\(|extends TokenRegistry/.test(readFileSync(path, 'utf8')),
      )
      .map((path) => relative(REPO, path));
    expect(makers).toEqual(['packages/engine/src/world/croupier.ts']);
  });
});

describe('REQ-REG-05 boards from every creation path share one GameBoards', () => {
  it.each(CREATION_PATHS)(
    'REQ-REG-05 %s builds into the registry of the given game',
    (_, build) => {
      const game = testGame();
      const { map } = build(game);
      const token = placeRock(map);
      expect(TokenRegistry.of(map)).toBe(game.tokens);
      expect(game.tokenById(token.id)).toBe(tokenOnBoard(map, token.id));
    },
  );

  it('REQ-REG-05 a board opened again under its map id replaces the earlier copy', () => {
    const game = testGame();
    const earlier = createServerWorld('camping', 'reg-camp', SEED, HERO, NO_GEAR, game);
    const stale = placeRock(earlier.map);
    const later = createServerWorld('camping', 'reg-camp', SEED, HERO, NO_GEAR, game);
    expect(game.loaded()).toEqual(['reg-camp']);
    expect(game.boardOf('reg-camp')).toBe(later.map);
    expect(TokenRegistry.of(earlier.map)).toBeNull();
    expect(game.tokenById(stale.id)).toBeNull();
  });
});

describe('REQ-REG-07 an unloaded board keeps only ids', () => {
  it('REQ-REG-07 unload takes every token of the board out of the registry', () => {
    const game = testGame();
    const home = createServerWorld('camping', 'reg-camp', SEED, HERO, NO_GEAR, game);
    const field = createServerWorld('cave', 'reg-cave', SEED, HERO, NO_GEAR, game);
    const homeToken = placeRock(home.map);
    const fieldToken = placeRock(field.map);
    game.unload(home.mapId);
    expect(game.tokens.size).toBe(1);
    expect(game.tokenById(fieldToken.id)).toBe(fieldToken);
    expect(game.tokenById(homeToken.id)).toBeNull();
    expect(game.placedOn(homeToken.id)).toBeNull();
    expect(TokenRegistry.of(home.map)).toBeNull();
  });

  it('REQ-REG-07 every read of an unloaded board throws BOARD_NOT_LOADED', () => {
    const game = testGame();
    const home = createServerWorld('camping', 'reg-camp', SEED, HERO, NO_GEAR, game);
    const { id } = placeRock(home.map);
    const [tile] = home.map.cells;
    game.unload(home.mapId);
    const notLoaded = expect.objectContaining({ code: 'BOARD_NOT_LOADED' }) as Error;
    expect(() => tokenOn(home.map, tile)).toThrow(notLoaded);
    expect(() => tokenOnBoard(home.map, id)).toThrow(notLoaded);
    expect(() => tokenAtHex(home.map, tile.coordinates)).toThrow(notLoaded);
    expect(() => tokensOnBoard(home.map)).toThrow(notLoaded);
    expect(() => {
      putTestToken(home.map, tile, null);
    }).toThrow(notLoaded);
    expect(() => game.load(home)).toThrow(notLoaded);
  });

  it('REQ-REG-07 the geometry of an unloaded board stays readable, it knows no token', () => {
    const game = testGame();
    const home = createServerWorld('camping', 'reg-camp', SEED, HERO, NO_GEAR, game);
    const loaded = home.map.toJSON();
    game.unload(home.mapId);
    expect(home.map.toJSON()).toEqual(loaded);
  });
});
