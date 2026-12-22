import { describe, expect, it, vi } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { emptyProgressState } from '../aggregates/progress-state';
import { DELVE_PROFILES } from '../content/delves';
import { emptyDelves, openDelve } from '../delves/delve-record';
import { grantToDraft } from '../inventory/apply-stock';
import { emptyInventoryState } from '../inventory/inventory-state';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { placeReturnPortal } from '../portal/portal-placement';
import { installQuestEntrances } from '../quests/world-entrances';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { stepDelveEntryPuzzle } from './delve-entry-puzzle';
import { GameBoards, croupierOf } from './game-boards';
import { productionGame, testGame } from './game-boards-test-setup';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';
import { enterPortalWorld, openPortalWorld, type PortalRun } from './portal-world';
import type { ServerWorld } from './server-world';
import { tokenIdOn } from './token-commands';
import type { WorldRun } from './world-commands';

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

function portalRun(world: ServerWorld): WorldRun {
  const progress = emptyProgressState(HERO);
  progress.knowledge.skills = { a_crest: 1, a_teleport: 6 };
  const draft = { current: emptyInventoryState(HERO), events: [] as never[] };
  grantToDraft(draft, HEXOBJECT_KEYS.RETURN_SCROLL, 2, 'dev');
  return { world, progress, inventory: draft.current, heroId: HERO, now: 1_000 };
}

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
    entranceId: 'silesia.10-3',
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

describe('BE-0c a refused Return Scroll portal rejects the command', () => {
  it('BE-0c the command is rejected with TOKEN_REFUSED and names no unplaced token', () => {
    const game = productionGame();
    const world = worldOn(game, 'cave');
    const run = portalRun(world);

    const outcome = openPortalWorld(run, freeBeside(world));

    expect(outcome).toMatchObject({ ok: false, code: 'TOKEN_REFUSED' });
    expect(unplacedTokenIds([game], { outcome, progress: run.progress })).toEqual([]);
  });

  it('BE-0c the scroll, the Will, the token serial and the board stay as they were', () => {
    const world = worldOn(productionGame(), 'cave');
    const run = portalRun(world);
    const before = JSON.stringify({ board: boardState(world), run });

    openPortalWorld(run, freeBeside(world));

    expect(JSON.stringify({ board: boardState(world), run })).toBe(before);
  });
});

describe('BE-0c a refused camp portal names no unplaced token', () => {
  it('BE-0c entering the portal leaves the hero portal without a camp token', () => {
    const silesiaGame = testGame();
    const silesia = worldOn(silesiaGame, 'silesia');
    const campGame = productionGame();
    const camp = worldOn(campGame, 'camping');
    const opened = openPortalWorld(portalRun(silesia), freeBeside(silesia));
    if (!opened.ok) throw new Error(opened.code);
    teleportHero(silesia, { ...opened.world.heroCoordinates! });
    const run: PortalRun = {
      ...portalRun(silesia),
      progress: opened.progress,
      inventory: opened.inventory,
      loadStored: (key) => (key === 'camping' ? camp : null),
      loadById: (id) => (id === camp.mapId ? camp : null),
      create: () => camp,
      game: campGame,
    };

    const there = enterPortalWorld(run);

    expect(there).toMatchObject({ ok: true, progress: { portal: { campTokenId: null } } });
    expect(unplacedTokenIds([silesiaGame, campGame], there)).toEqual([]);
  });
});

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
    placeReturnPortal(world.map, spot);
    const next = game.croupier.nextTokenSerial;

    const refused = croupierOf(world.map).placeNewToken(
      world.map,
      tileAt(world, spot).coordinates,
      (id) => HexObjectFactory.create(id, HEXOBJECT_KEYS.RETURN_PORTAL),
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
    const id = placeReturnPortal(world.map, spot);

    expect(refused).toEqual({ kind: 'REFUSED', tokenKind: EHexobjectGroup.CREATURE });
    expect(id).not.toBeNull();
    expect(createSquad).toHaveBeenCalledExactlyOnceWith(id);
    expect(game.tokenById(id!)?.id).toBe(id);
  });
});
