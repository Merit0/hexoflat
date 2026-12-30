import { beforeEach, describe, expect, it } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';
import { BOARD_COLUMNS, BOARD_ROWS } from '../boards/board-size';
import { cellIndexOf, neighbourCells } from '../boards/board-queries';
import { freeNeighbour, putObject, runOf } from '../chests/chest-test-setup';
import { DELVE_SMALL_CAVE_MODEL } from '../content/boards/models/delve-small-cave';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { SurfaceLocationKey } from '../registry/location-key';
import { coordinateKey, hexDistance } from '../utils/hex-utils';
import { terrainPassable } from '../world/cell-entry';
import { ENABLED_TOKEN_KINDS } from '../world/enabled-token-kinds';
import { exploreCells } from '../world/exploration-test-setup';
import { croupierOf, type GameBoards } from '../world/game-boards';
import { productionGame, testGameOfKinds } from '../world/game-boards-test-setup';
import { heroCellOf } from '../world/hero-presence';
import { createServerWorldWithoutHero, teleportHero } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import type { ServerWorld } from '../world/server-world';
import { tokenAtHex, tokenCellOf, tokenIdOn, tokensOnBoard } from '../world/token-commands';
import { withTokensLaidOut } from '../world/token-layout';
import { travelWorld } from '../world/travel';
import type { TravelArrival, TravelOutcome, TravelRun } from '../world/travel-types';
import { interact } from './interact';

const HERO = 'hero-1';
const SEEDS = Array.from({ length: 500 }, (_, index) => `small-cave-${index}`);
const SILESIA = {
  board: 'silesia',
  at: { columnIndex: 10, rowIndex: 3 },
  beside: { columnIndex: 11, rowIndex: 3 },
  scheme: 'silesia-cave-north',
} as const;
const ENTRANCES = [
  SILESIA,
  {
    board: 'silesia-north',
    at: { columnIndex: 13, rowIndex: 11 },
    beside: { columnIndex: 13, rowIndex: 10 },
    scheme: 'silesia-cave-west',
  },
  {
    board: 'silesia-south',
    at: { columnIndex: 11, rowIndex: 3 },
    beside: { columnIndex: 12, rowIndex: 4 },
    scheme: 'silesia-cave-south',
  },
] as const;

interface EntrancePlace {
  readonly board: SurfaceLocationKey;
  readonly at: IHexCoordinates;
  readonly beside: IHexCoordinates;
}

let game: GameBoards;

beforeEach(() => {
  game = productionGame();
});

function besideEntrance({ board, at, beside }: EntrancePlace): TravelRun {
  const opened = createServerWorldWithoutHero(board, board, 'seed', HERO, NO_GEAR, game);
  const world = withTokensLaidOut(opened, 'DRAWN');
  exploreCells(world.map, at);
  teleportHero(world, beside);
  return {
    ...runOf(world),
    game,
    loadStored: (key) => (key === board ? world : null),
    loadById: () => null,
    create: () => {
      throw new Error('no new board in this test');
    },
  };
}

function enter(run: TravelRun, at: IHexCoordinates): TravelOutcome {
  return interact(run, {
    toolId: `${HERO}:hand:weapon`,
    targetId: tokenIdOn(run.world.map, { coordinates: at }) ?? 'missing',
    action: EHexActionType.ENTER,
  });
}

function arrived(outcome: TravelOutcome): TravelArrival {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome;
}

function exitOf({ map }: ServerWorld): IHexCoordinates {
  const exit = tokensOnBoard(map).find(
    ({ hexobjectKey }) => hexobjectKey === HEXOBJECT_KEYS.CAVE_EXIT,
  );
  return tokenCellOf(map, exit!.id)!.coordinates;
}

function runIn(run: TravelRun, { destination, progress }: TravelArrival): TravelRun {
  return { ...run, world: destination, progress };
}

function writeScheme({ world }: TravelRun, at: IHexCoordinates, scheme: string): void {
  const token = tokenAtHex(world.map, at);
  if (token?.groupType !== EHexobjectGroup.CONSTRUCTION) throw new Error('no entrance');
  croupierOf(world.map).changeTokenState(world.map, token.id, {
    ...token,
    construction: { ...token.construction, delveProfileId: scheme },
  });
}

function connectedCells(map: HexMapModel): number {
  const cells = cellIndexOf(map);
  const first = map.cells.find(terrainPassable)!;
  const seen = new Map([[coordinateKey(first.coordinates), first]]);
  for (const cell of seen.values())
    for (const next of neighbourCells(cells, cell.coordinates).filter(terrainPassable))
      seen.set(coordinateKey(next.coordinates), next);
  return seen.size;
}

function smallCaves(): HexMapModel[] {
  const input = { boardId: 'small-cave', mapId: 'cave', params: { tier: 1 } };
  return SEEDS.map((seed) => runBoardPipeline(DELVE_SMALL_CAVE_MODEL, { ...input, seed }).map);
}

describe('REQ-CAVE-009 the small cave is one room', () => {
  it('REQ-CAVE-009 500 seeds give 19 floor cells and a doorway that are all connected', () => {
    const maps = smallCaves();

    const walkable = maps.map(({ cells }) => cells.filter(terrainPassable).length);

    expect(new Set(walkable)).toEqual(new Set([20]));
    expect(new Set(maps.map(connectedCells))).toEqual(new Set([20]));
  });

  it('REQ-CAVE-009 500 seeds stay inside the 18x17 frame', () => {
    const cells = smallCaves().flatMap((map) => map.cells.map(({ coordinates }) => coordinates));

    const outside = cells.filter(
      ({ columnIndex, rowIndex }) =>
        columnIndex < 0 || columnIndex >= BOARD_COLUMNS || rowIndex < 0 || rowIndex >= BOARD_ROWS,
    );

    expect([BOARD_COLUMNS, BOARD_ROWS]).toEqual([18, 17]);
    expect(outside).toEqual([]);
  });
});

describe('REQ-CAVE-010 the cave holds the exit and the hero', () => {
  it('REQ-CAVE-010 REQ-DB-006 the board has the exit, the hero and the boulders of its border', () => {
    const { destination } = arrived(enter(besideEntrance(SILESIA), SILESIA.at));

    const kinds = tokensOnBoard(destination.map).map(({ hexobjectKey }) => hexobjectKey);
    const others = kinds.filter((kind) => kind !== HEXOBJECT_KEYS.BOULDER);
    const walls = destination.map.cells.filter((cell) => !terrainPassable(cell));

    expect(others.sort()).toEqual([HEXOBJECT_KEYS.CAVE_EXIT, HEXOBJECT_KEYS.HERO]);
    expect(kinds).toHaveLength(others.length + 5 * walls.length);
  });

  it('REQ-CAVE-010 the hero stands beside the exit', () => {
    const { destination } = arrived(enter(besideEntrance(SILESIA), SILESIA.at));

    expect(hexDistance(heroCellOf(destination)!, exitOf(destination))).toBe(1);
  });
});

describe('REQ-CAVE-012 ENTER on an entrance', () => {
  it.each(ENTRANCES)('REQ-CAVE-012 the entrance of $board takes 2 Will', (entrance) => {
    const run = besideEntrance(entrance);

    const { progress, events } = arrived(enter(run, entrance.at));

    expect(progress.knowledge.current).toBe(run.progress.knowledge.current - 2);
    expect(events.filter(({ type }) => type === 'WILL_SPENT')).toMatchObject([
      { payload: { amount: 2, reason: 'entry' } },
    ]);
  });

  it.each(ENTRANCES)('REQ-CAVE-012 the entrance of $board moves the hero token', (entrance) => {
    const run = besideEntrance(entrance);
    const hero = game.tokenById(HERO);

    const { destination } = arrived(enter(run, entrance.at));

    expect(destination.locationKey).toBe('cave');
    expect(game.placedOn(HERO)).toBe(destination.map.id);
    expect(game.tokenById(HERO)).toBe(hero);
    expect(heroCellOf(run.world)).toBeNull();
  });
});

it('REQ-CAVE-013 too little Will changes nothing', () => {
  const run = besideEntrance(SILESIA);
  run.progress.knowledge.current = 1;
  const before = structuredClone(run.progress);

  const outcome = enter(run, SILESIA.at);

  expect(outcome).toMatchObject({ ok: false, code: 'INSUFFICIENT_WILL' });
  expect(run.progress).toEqual(before);
  expect(heroCellOf(run.world)).toEqual(SILESIA.beside);
  expect(game.loaded()).toEqual([SILESIA.board]);
});

describe('REQ-CAVE-014 ENTER on the exit', () => {
  it.each(ENTRANCES)('REQ-CAVE-014 the hero returns beside the entrance of $board', (entrance) => {
    const run = besideEntrance(entrance);
    const there = arrived(enter(run, entrance.at));

    const back = arrived(enter(runIn(run, there), exitOf(there.destination)));

    expect(back.destination).toBe(run.world);
    expect(hexDistance(heroCellOf(run.world)!, entrance.at)).toBe(1);
    expect(back.removed).toEqual([there.destination.map.id]);
    expect(back.progress.delves?.records).toEqual({});
  });

  it.each(ENTRANCES)(
    'REQ-RESOURCE-004 WORLD_TRAVEL from the cave of $board lands on a cell without a token',
    (entrance) => {
      for (let steps = 0; steps < 20; steps += 1) {
        game = productionGame();
        const run = besideEntrance(entrance);
        const there = arrived(enter(run, entrance.at));
        there.progress.steps = steps;
        const exit = exitOf(there.destination);
        exploreCells(there.destination.map, exit);

        const back = arrived(travelWorld(runIn(run, there), { kind: 'gate', coordinates: exit }));

        const landing = heroCellOf(back.destination)!;
        expect(hexDistance(landing, entrance.at)).toBe(1);
        expect(tokenAtHex(back.destination.map, landing)).toBeNull();
      }
    },
  );

  it('REQ-CAVE-014 the exit is free at zero Will', () => {
    const run = besideEntrance(SILESIA);
    run.progress.knowledge.current = 2;
    const there = arrived(enter(run, SILESIA.at));

    const back = arrived(enter(runIn(run, there), exitOf(there.destination)));

    expect(back.progress.knowledge.current).toBe(0);
    expect(back.events.map(({ type }) => type)).not.toContain('WILL_SPENT');
  });
});

it('REQ-CAVE-015 the next entry makes another cave', () => {
  const run = besideEntrance(SILESIA);
  const first = arrived(enter(run, SILESIA.at));
  const back = arrived(enter(runIn(run, first), exitOf(first.destination)));

  const second = arrived(enter(runIn(run, back), SILESIA.at));

  expect(second.destination.map.id).not.toBe(first.destination.map.id);
  expect(second.destination.worldSeed).not.toBe(first.destination.worldSeed);
});

it.each(ENTRANCES)('REQ-CAVE-017 the entrance of $board opens $scheme', (entrance) => {
  const { progress } = arrived(enter(besideEntrance(entrance), entrance.at));

  expect(Object.values(progress.delves!.records)).toMatchObject([{ profileId: entrance.scheme }]);
});

it('REQ-CAVE-018 an unknown scheme id is refused and takes no Will', () => {
  const run = besideEntrance(SILESIA);
  const before = structuredClone(run.progress);
  writeScheme(run, SILESIA.at, 'no-such-scheme');

  expect(enter(run, SILESIA.at)).toMatchObject({ ok: false, code: 'UNKNOWN_DELVE_PROFILE' });
  expect(run.progress).toEqual(before);
});

it.each([HEXOBJECT_KEYS.DELVE_DESCENT, HEXOBJECT_KEYS.DELVE_EXIT_PORTAL])(
  'REQ-CAVE-003 ENTER on %s is still closed',
  (kind) => {
    game = testGameOfKinds(...ENABLED_TOKEN_KINDS, kind);
    const outside = besideEntrance(SILESIA);
    const inside = runIn(outside, arrived(enter(outside, SILESIA.at)));
    const at = freeNeighbour(inside.world, heroCellOf(inside.world)!);
    putObject(inside.world, at, kind);

    expect(enter(inside, at)).toMatchObject({ ok: false, code: 'DUNGEON_CLOSED' });
  },
);

it('REQ-GATE-053 a cave entrance in the camp is refused and takes no Will', () => {
  const outside = besideEntrance(SILESIA);
  const camp = createServerWorldWithoutHero('camping', 'camp', 'seed', HERO, NO_GEAR, game);
  const at = { columnIndex: 7, rowIndex: 5 };
  teleportHero(camp, at);
  const beside = freeNeighbour(camp, at);
  const id = 'cave-in-camp';
  const overrides = { delveProfileId: SILESIA.scheme };
  game.croupier.restoreToken(
    camp.map,
    beside,
    HexObjectFactory.create(id, 'cave-entrance', overrides),
  );
  const run = { ...outside, world: camp };
  const before = structuredClone(run.progress);

  expect(enter(run, beside)).toMatchObject({ ok: false, code: 'DIMENSION_RELATION_FORBIDDEN' });
  expect(run.progress).toEqual(before);
});

it('REQ-DELVE-004 ENTER on an entrance with an open cave returns to the same cave', () => {
  const run = besideEntrance(SILESIA);
  const first = arrived(enter(run, SILESIA.at));
  teleportHero(run.world, SILESIA.beside);
  const outside = { ...run, progress: first.progress, loadById: () => first.destination };

  const again = arrived(enter(outside, SILESIA.at));

  expect(again.destination).toBe(first.destination);
  expect(again.progress.delves).toEqual(first.progress.delves);
});

it('REQ-CAVE-012 an entrance that the delve access rules block takes no Will', () => {
  const delveAccess = { silesia: { blocked: true, blockedEntrances: [] } };
  const run = { ...besideEntrance(SILESIA), delveAccess };
  const before = structuredClone(run.progress);

  const outcome = enter(run, SILESIA.at);

  expect(outcome).toMatchObject({ ok: false, code: 'DELVE_DISABLED' });
  expect(run.progress).toEqual(before);
});
