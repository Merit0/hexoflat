import { describe, expect, it, vi } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { emptyProgressState } from '../aggregates/progress-state';
import { DELVE_PROFILES } from '../content/delves';
import { emptyDelves, openDelve } from '../delves/delve-record';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { installQuestEntrances } from '../quests/world-entrances';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { stepDelveEntryPuzzle } from './delve-entry-puzzle';
import { GameBoards, croupierOf } from './game-boards';
import { productionGame, testGame } from './game-boards-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import type { ServerWorld } from './server-world';
import { tokenIdOn } from './token-commands';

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
  return getHexNeighbors(world.heroCoordinates!).find((hex) => {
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

function lostPuzzle(world: ServerWorld) {
  const origin = world.heroCoordinates!;
  const [first, wrong, right] = getHexNeighbors(origin).filter((hex) => !!tileAt(world, hex));
  world.entryPuzzle = {
    kind: 'secret-path',
    origin,
    descent: first,
    trail: [first, right],
    terms: [1, 2],
    rule: { kind: 'arith', start: 1, step: 1 },
    hintSteps: 1,
    solved: 1,
    choices: [{ hex: wrong, number: 7 }],
  };
  const { record } = openDelve(emptyDelves(), {
    heroId: HERO,
    entranceId: 'silesia.10:3',
    secret: 'be-0c',
    profile: DELVE_PROFILES[0],
  });
  return { record, from: first, to: wrong };
}

function revealedCells(world: ServerWorld): string[] {
  return world.map.cells
    .filter(({ isRevealed }) => isRevealed)
    .map(({ coordinates }) => coordinateKey(coordinates));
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

describe('BE-0c a lost secret path with a refused enemy records no placement', () => {
  it('BE-0c DELVE_ENTRY_PUZZLE_LOST carries an empty payload', () => {
    const game = productionGame();
    const world = worldOn(game, 'cave');
    const { record, from, to } = lostPuzzle(world);

    const events = stepDelveEntryPuzzle(world, record, from, to);

    expect(events).toEqual([{ type: 'DELVE_ENTRY_PUZZLE_LOST', payload: {} }]);
  });

  it('BE-0c no cell is revealed and the token serial stays', () => {
    const world = worldOn(productionGame(), 'cave');
    const { record, from, to } = lostPuzzle(world);
    const before = {
      revealed: revealedCells(world),
      serial: GameBoards.ofBoard(world.map).croupier.nextTokenSerial,
    };

    stepDelveEntryPuzzle(world, record, from, to);

    expect({
      revealed: revealedCells(world),
      serial: GameBoards.ofBoard(world.map).croupier.nextTokenSerial,
    }).toEqual(before);
  });
});

describe('BE-0c a placed new token takes the next id', () => {
  it('REQ-CMD-01 refuses creation on an occupied cell without consuming an id', () => {
    const game = testGame(new Set([EHexobjectGroup.CONSTRUCTION]));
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
    const game = testGame(new Set([EHexobjectGroup.CONSTRUCTION]));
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

    expect(refused).toEqual({ kind: 'REFUSED', tokenKind: EHexobjectGroup.CREATURE });
    expect(createSquad).toHaveBeenCalledExactlyOnceWith(id);
    expect(game.tokenById(id)?.id).toBe(id);
  });
});
