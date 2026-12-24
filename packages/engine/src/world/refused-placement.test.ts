import { heroCellOf, HeroPlacementRefusedError, moveHero } from './hero-presence';
import { describe, expect, it, vi } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { emptyProgressState } from '../aggregates/progress-state';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { NO_GEAR } from './hero-sight-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { installQuestEntrances } from '../quests/world-entrances';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { GameBoards, croupierOf } from './game-boards';
import {
  productionGame,
  putTestToken,
  testBoard,
  testGame,
  testGameOfKinds,
} from './game-boards-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import type { ServerWorld } from './server-world';
import { tokenIdOn, tokensOnBoard } from './token-commands';

const HERO = 'hero-1';
const PLAY_TOKEN_ID = /^\S+:t\d+$/;

function unplacedTokenIds(games: readonly GameBoards[], value: unknown): string[] {
  const ids: string[] = [];
  JSON.stringify(value, (_key, field: unknown) => {
    if (typeof field === 'string' && PLAY_TOKEN_ID.test(field)) ids.push(field);
    return field;
  });
  return ids.filter((id) => games.every((game) => game.placedOn(id) === null));
}

function boardState(world: ServerWorld) {
  return JSON.stringify({
    map: world.map.toJSON(),
    serial: GameBoards.ofBoard(world.map).croupier.nextTokenSerial,
  });
}

function tileAt(world: ServerWorld, at: IHexCoordinates): HexTileModel {
  return world.map.cells.find(
    ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(at),
  )!;
}

function freeBeside(world: ServerWorld): IHexCoordinates {
  return getHexNeighbors(heroCellOf(world)!).find((hex) => {
    const tile = tileAt(world, hex);
    return (
      !!tile &&
      tile.cellType === 'ground' &&
      tokenIdOn(world.map, tile) === null &&
      !tile.mapConnector
    );
  })!;
}

function worldOn(game: GameBoards, locationKey: 'silesia' | 'cave' | 'camping') {
  return createServerWorld(locationKey, `${locationKey}-map`, 'seed', HERO, NO_GEAR, game);
}

const createGate = (id: string) => HexObjectFactory.create(id, HEXOBJECT_KEYS.HOMELAND_GATE);

function questProgress() {
  const progress = emptyProgressState(HERO);
  progress.quests.active.push({ questId: 'seeker-1', progress: 0, state: 'active' });
  return progress;
}

describe('BE-0c a refused quest entrance records no placement', () => {
  it('BE-0c no binding names an unplaced token', () => {
    const game = productionGame();
    const world = worldOn(game, 'silesia');

    installQuestEntrances(world, questProgress());

    expect(unplacedTokenIds([game], world.questEntrances)).toEqual([]);
  });

  it('BE-0c the board and its token serial stay and no binding is recorded', () => {
    const world = worldOn(productionGame(), 'silesia');
    const before = boardState(world);

    const changed = installQuestEntrances(world, questProgress());

    expect({ changed, board: boardState(world), bindings: world.questEntrances }).toEqual({
      changed: false,
      board: before,
      bindings: {},
    });
  });
});

describe('REQ-TOOL-42 the croupier accepts a token by its own kind', () => {
  const place = (world: ServerWorld, key: 'HAND' | 'AXE') =>
    croupierOf(world.map).placeNewToken(world.map, freeBeside(world), (id) =>
      HexObjectFactory.create(id, HEXOBJECT_KEYS[key]),
    );

  it('REQ-TOOL-42 an enabled axe is placed and a hand of the same group is refused', () => {
    const world = worldOn(testGameOfKinds(HEXOBJECT_KEYS.HERO, HEXOBJECT_KEYS.AXE), 'silesia');

    expect(place(world, 'HAND')).toEqual({ kind: 'REFUSED', tokenKind: HEXOBJECT_KEYS.HAND });
    expect(tokensOnBoard(world.map).map(({ id }) => id)).toEqual([HERO]);
    expect(place(world, 'AXE')).toMatchObject({
      kind: 'PLACED',
      token: { hexobjectKey: 'axe' },
    });
  });

  it('REQ-TOOL-42 the game places neither a hand nor an axe on a board', () => {
    const world = worldOn(productionGame(), 'silesia');

    expect(place(world, 'HAND')).toEqual({ kind: 'REFUSED', tokenKind: HEXOBJECT_KEYS.HAND });
    expect(place(world, 'AXE')).toEqual({ kind: 'REFUSED', tokenKind: HEXOBJECT_KEYS.AXE });
    expect(tokensOnBoard(world.map).map(({ id }) => id)).toEqual([HERO]);
  });
});

it.each(['the same board', 'another board'])(
  'REQ-TOOL-20 a refused move of the hero onto a taken cell of %s leaves it in place',
  (target) => {
    const world = worldOn(testGame(), 'silesia');
    const game = GameBoards.ofBoard(world.map);
    const start = heroCellOf(world);
    const isSame = target === 'the same board';
    const map = isSame ? world.map : testBoard({ id: 'other', width: 3, height: 3 }, game);
    const taken = isSame ? freeBeside(world) : { columnIndex: 1, rowIndex: 1 };
    putTestToken(map, map.tileAt(taken)!, HexObjectFactory.create('rock', HEXOBJECT_KEYS.ROCK));
    game.tokenEvents.drain();

    expect(() => moveHero({ map }, { id: HERO, sight: NO_GEAR }, taken)).toThrow(
      HeroPlacementRefusedError,
    );

    expect(heroCellOf(world)).toEqual(start);
    expect(game.tokenEvents.drain()).toEqual([]);
  },
);

describe('BE-0c a placed new token takes the next id', () => {
  it('REQ-CMD-01 refuses creation on an occupied cell without consuming an id', () => {
    const game = testGame(new Set([EHexobjectGroup.HERO, EHexobjectGroup.CONSTRUCTION]));
    const world = worldOn(game, 'cave');
    const spot = freeBeside(world);
    croupierOf(world.map).placeNewToken(world.map, spot, createGate);
    const next = game.croupier.nextTokenSerial;

    const refused = croupierOf(world.map).placeNewToken(
      world.map,
      tileAt(world, spot).coordinates,
      createGate,
    );

    expect(refused).toEqual({ kind: 'REFUSED', code: 'TOKEN_CELL_TAKEN' });
    expect(game.croupier.nextTokenSerial).toBe(next);
  });

  it('BE-0c a refused placement leaves the next game token id available', () => {
    const game = testGame(new Set([EHexobjectGroup.HERO, EHexobjectGroup.CONSTRUCTION]));
    const world = worldOn(game, 'cave');
    const spot = freeBeside(world);
    const createSquad = vi.fn((id: string) =>
      HexObjectFactory.create(id, HEXOBJECT_KEYS.SKELETON_PACK),
    );

    const refused = croupierOf(world.map).placeNewToken(
      world.map,
      tileAt(world, spot).coordinates,
      createSquad,
    );
    const placed = croupierOf(world.map).placeNewToken(world.map, spot, createGate);
    if (placed.kind === 'REFUSED') throw new Error('REFUSED');
    const { id } = placed.token;

    expect(refused).toEqual({ kind: 'REFUSED', tokenKind: HEXOBJECT_KEYS.SKELETON_PACK });
    expect(createSquad).toHaveBeenCalledExactlyOnceWith(id);
    expect(game.tokenById(id)?.id).toBe(id);
  });
});
