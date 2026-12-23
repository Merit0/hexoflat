import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { putObject, runOf } from '../chests/chest-test-setup';
import { playerActor } from '../actors/actor-command';
import { BOARD_COLUMNS, BOARD_ROWS } from '../boards/board-size';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import type { CellGeometry } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { toolsOf } from '../tools/hero-tools';
import { placeActorTool, returnActorTool, toolInRingOf } from './tool-ring';
import { anyFreeCell, canEnter, freeCellNear, HERO_ARRIVAL, HERO_STEP } from './cell-entry';
import { projectWorldForClient } from './client-projection';
import { game, HERO, standBeside } from './delve-world-test-setup';
import { exploreBoard } from './exploration-test-setup';
import { GameBoards } from './game-boards';
import { testBoard, testGame } from './game-boards-test-setup';
import { heroCellOf, heroToolActor, HeroPlacementRefusedError, moveHero } from './hero-presence';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { reloadedWorld, savedBoardOf } from './saved-board-test-setup';
import { boardCellsWithTokens, tokenAtHex, tokensOnBoard } from './token-commands';
import { travelWorld } from './travel';
import {
  actInWorld,
  stepWithPayment,
  heroOf,
  stepWorld,
  type WorldAction,
  type WorldRun,
} from './world-commands';
import { walkWorld, worldReachOf } from './world-walk';
import { PLAIN_WALK } from './world-walk-test-setup';

vi.mock('../tools/hero-tools', async (original) => ({
  ...(await original<typeof import('../tools/hero-tools')>()),
  ENABLED_TOOL_KINDS: ['hand', 'axe'],
}));

const HAND = `${HERO}:hand`;
const AXE = `${HERO}:axe`;
const at = (columnIndex: number, rowIndex = 3) => ({ columnIndex, rowIndex });
const CENTRE = at(3);
const [FIRST, SECOND, THIRD] = getHexNeighbors(CENTRE);

function scene(...drawn: CellGeometry[]): WorldRun {
  const world = createServerWorld('silesia', 'ring', 'ring-seed', HERO, NO_GEAR, testGame());
  world.map = testBoard({ id: 'ring', width: 7, height: 7, drawn });
  exploreBoard(world.map);
  teleportHero(world, CENTRE);
  const run = runOf(world);
  run.progress.knowledge.current = 50;
  GameBoards.ofBoard(world.map).tokenEvents.drain();
  return run;
}

const act = (run: WorldRun, action: WorldAction) =>
  actInWorld(run, { actor: playerActor(HERO), action });
const put = (run: WorldRun, toolId: string, cell: IHexCoordinates) =>
  act(run, { kind: 'place-tool', toolId, cell });
const takeBack = (run: WorldRun) => act(run, { kind: 'return-tool' });

function ringOf(map: HexMapModel) {
  const { tokens } = GameBoards.ofBoard(map);
  return tokensOnBoard(map)
    .filter(({ id }) => id !== HERO && id.startsWith(`${HERO}:`))
    .map(({ id }) => ({ id, at: tokens.placeOf(id)!.at }));
}

const eventsOf = ({ world }: WorldRun) =>
  GameBoards.ofBoard(world.map)
    .tokenEvents.drain()
    .map(({ type, payload }) => `${type} ${payload.tokenId}`);

const stateOf = (run: WorldRun) =>
  structuredClone({
    saved: savedBoardOf(run.world),
    progress: run.progress,
    inventory: run.inventory,
  });

describe('REQ-RING-02 the ring ends where the board ends', () => {
  const columns = Array.from({ length: BOARD_COLUMNS }, (_, column) => column);
  const rows = Array.from({ length: BOARD_ROWS }, (_, row) => row);
  const border = columns
    .flatMap((column) => rows.map((row) => at(column, row)))
    .filter(
      ({ columnIndex, rowIndex }) =>
        [0, BOARD_COLUMNS - 1].includes(columnIndex) || [0, BOARD_ROWS - 1].includes(rowIndex),
    );

  it('REQ-RING-02 at every edge and corner a tool stands only on cells of the board', () => {
    const map = testBoard({ id: 'edges', width: BOARD_COLUMNS, height: BOARD_ROWS });
    let refused = 0;
    for (const centre of border) {
      teleportHero({ map }, centre);
      for (const cell of getHexNeighbors(centre)) {
        const onBoard = map.tileAt(cell) !== undefined;
        const refusal = placeActorTool(map, heroToolActor(HERO), { toolId: HAND, cell });
        expect(refusal, `${coordinateKey(centre)} > ${coordinateKey(cell)}`).toBe(
          onBoard ? null : 'TOOL_CELL_NOT_IN_RING',
        );
        if (!onBoard) refused += 1;
      }
    }
    expect(refused).toBeGreaterThan(border.length);
  });
});

describe('REQ-TOOL-09 an actor keeps at most one tool in its ring', () => {
  it('REQ-TOOL-09 places, turns, switches and returns with the existing token events', () => {
    const run = scene();
    const { knowledge } = structuredClone(run.progress);

    expect(put(run, HAND, FIRST)).toMatchObject({ ok: true });
    expect(ringOf(run.world.map)).toEqual([{ id: HAND, at: FIRST }]);
    expect(eventsOf(run)).toEqual([`TOKEN_PLACED ${HAND}`]);

    expect(put(run, HAND, SECOND)).toMatchObject({ ok: true });
    expect(ringOf(run.world.map)).toEqual([{ id: HAND, at: SECOND }]);
    expect(eventsOf(run)).toEqual([`TOKEN_MOVED ${HAND}`]);

    expect(put(run, AXE, THIRD)).toMatchObject({ ok: true });
    expect(ringOf(run.world.map)).toEqual([{ id: AXE, at: THIRD }]);
    expect(eventsOf(run)).toEqual([`TOKEN_REMOVED ${HAND}`, `TOKEN_PLACED ${AXE}`]);

    expect(put(run, HAND, THIRD)).toMatchObject({ ok: true });
    expect(ringOf(run.world.map)).toEqual([{ id: HAND, at: THIRD }]);

    expect(takeBack(run)).toMatchObject({ ok: true });
    expect(ringOf(run.world.map)).toEqual([]);
    expect(run.progress.knowledge).toEqual(knowledge);
    expect(stepWorld(run, FIRST)).toMatchObject({ ok: true });
  });

  it('REQ-TOOL-09 the snapshot shows the placed tool, and a reload keeps it', () => {
    const run = scene();
    put(run, HAND, FIRST);
    const { tokens, tools } = projectWorldForClient(run.world, 'PLAYER');
    expect(tokens).toContainEqual({ id: HAND, kind: 'hand', coordinates: FIRST });
    expect(tools).toEqual([
      { id: HAND, kind: 'hand' },
      { id: AXE, kind: 'axe' },
    ]);

    const home = game().run.world;
    const cell = getHexNeighbors(heroCellOf(home)!).find((hex) => home.map.tileAt(hex))!;
    expect(placeActorTool(home.map, heroToolActor(HERO), { toolId: HAND, cell })).toBeNull();
    expect(ringOf(reloadedWorld(home).map)).toEqual([{ id: HAND, at: cell }]);
  });
});

it('REQ-TOOL-09 an enemy with its own tool list uses its own ring beside the hero', () => {
  const run = scene();
  const { map } = run.world;
  putObject(run.world, SECOND, HEXOBJECT_KEYS.SKELETON_PACK);
  const tokenId = tokenAtHex(map, SECOND)!.id;
  const enemy = { tokenId, tools: toolsOf(tokenId, ['hand']) };
  const [{ id: toolId }] = enemy.tools;
  const { tokens } = GameBoards.ofBoard(map);
  const hero = heroToolActor(HERO);
  put(run, HAND, FIRST);

  expect(placeActorTool(map, enemy, { toolId: HAND, cell: CENTRE })).toBe('TOOL_NOT_AVAILABLE');
  expect(placeActorTool(map, enemy, { toolId, cell: CENTRE })).toBeNull();

  expect(tokens.placeOf(toolId)!.at).toEqual(CENTRE);
  expect([toolInRingOf(map, enemy), toolInRingOf(map, hero)]).toEqual([toolId, HAND]);
  expect(returnActorTool(map, enemy)).toBeNull();
  expect([toolInRingOf(map, enemy), toolInRingOf(map, hero)]).toEqual([null, HAND]);
  expect(placeActorTool(map, { tokenId, tools: [] }, { toolId, cell: CENTRE })).toBe(
    'TOOL_NOT_AVAILABLE',
  );
});

describe('REQ-TOOL-10 each refusal has its own code and changes nothing', () => {
  const holding = () => {
    const run = scene();
    put(run, HAND, FIRST);
    return run;
  };
  const cases: [string, string, () => WorldRun, (run: WorldRun) => { ok: boolean }][] = [
    ['another actor', 'TOOL_NOT_AVAILABLE', holding, (run) => put(run, 'hero-2:hand', SECOND)],
    ['a disabled kind', 'TOOL_NOT_AVAILABLE', holding, (run) => put(run, `${HERO}:saw`, SECOND)],
    ['a far cell', 'TOOL_CELL_NOT_IN_RING', holding, (run) => put(run, AXE, at(6, 6))],
    ['the centre', 'TOOL_CELL_NOT_IN_RING', holding, (run) => put(run, HAND, CENTRE)],
    ['the same place', 'TOOL_ALREADY_THERE', holding, (run) => put(run, HAND, FIRST)],
    ['an empty ring', 'TOOL_RING_EMPTY', scene, takeBack],
    ['a step', 'TOOL_IN_RING', holding, (run) => stepWorld(run, SECOND)],
    ['a walk', 'TOOL_IN_RING', holding, (run) => walkWorld(run, at(5), PLAIN_WALK)],
    [
      'a step paid in another way',
      'TOOL_IN_RING',
      holding,
      (run) =>
        stepWithPayment(run, heroOf(run)!, SECOND, (progress) => ({
          ok: true,
          progress,
          events: [],
        })),
    ],
  ];

  it.each(cases)('REQ-TOOL-10 %s: %s', (_name, code, prepare, command) => {
    const run = prepare();
    const before = stateOf(run);
    eventsOf(run);

    expect(command(run)).toMatchObject({ ok: false, code });

    expect(stateOf(run)).toEqual(before);
    expect(eventsOf(run)).toEqual([]);
  });
});

describe('REQ-TOOL-11 a tool token does not occupy its cell', () => {
  const answers = ({ world, progress, inventory }: WorldRun) => {
    const board = boardCellsWithTokens(world.map);
    return {
      step: world.map.cells.map((cell) => canEnter(cell, HERO_STEP, board)),
      arrival: world.map.cells.map((cell) => canEnter(cell, HERO_ARRIVAL, board)),
      near: getHexNeighbors(CENTRE).map((cell) => freeCellNear(board, cell)),
      any: anyFreeCell(board),
      reach: worldReachOf(world, { progress, inventory }),
      objects: world.map.cells.map(({ coordinates }) => tokenAtHex(world.map, coordinates)?.id),
    };
  };

  it('REQ-TOOL-11 it lies on ground, water, a rock, a key and a gate and changes no answer', () => {
    const [ground, water, rock, key, gate] = getHexNeighbors(CENTRE);
    const run = scene({ coordinates: water, cellType: 'water' });
    putObject(run.world, rock, HEXOBJECT_KEYS.ROCK);
    putObject(run.world, key, HEXOBJECT_KEYS.DELVE_KEY);
    putObject(run.world, gate, HEXOBJECT_KEYS.CAMPING_ENTRANCE);
    const before = answers(run);

    for (const cell of [ground, water, rock, key, gate]) {
      expect(put(run, HAND, cell), coordinateKey(cell)).toMatchObject({ ok: true });
      expect(answers(run), coordinateKey(cell)).toEqual(before);
    }
  });

  it('REQ-TOOL-11 another token may arrive on its cell', () => {
    const run = scene();
    put(run, HAND, FIRST);
    putObject(run.world, FIRST, HEXOBJECT_KEYS.ROCK);
    expect(tokenAtHex(run.world.map, FIRST)?.hexobjectKey).toBe(HEXOBJECT_KEYS.ROCK);
    expect(toolInRingOf(run.world.map, heroToolActor(HERO))).toBe(HAND);
  });
});

describe('REQ-TOOL-12 the ring is empty after its centre leaves', () => {
  it('REQ-TOOL-12 crossing a gate takes the tool off before the hero', () => {
    const { run } = game();
    const gate = standBeside(run.world, HEXOBJECT_KEYS.CAMPING_ENTRANCE);
    expect(put(run, HAND, gate)).toMatchObject({ ok: true });
    eventsOf(run);

    const out = travelWorld(run, { kind: 'gate', coordinates: gate });

    if (!out.ok) throw new Error(out.code);
    expect(ringOf(out.departed.map)).toEqual([]);
    expect(ringOf(out.destination.map)).toEqual([]);
    expect(eventsOf(run)).toEqual([
      `TOKEN_REMOVED ${HAND}`,
      `TOKEN_REMOVED ${HERO}`,
      `TOKEN_PLACED ${HERO}`,
    ]);
  });

  it('REQ-TOOL-12 a respawn on the same board takes the tool off, staying put does not', () => {
    const run = scene();
    put(run, HAND, FIRST);
    teleportHero(run.world, CENTRE);
    expect(toolInRingOf(run.world.map, heroToolActor(HERO))).toBe(HAND);
    eventsOf(run);

    teleportHero(run.world, at(5));

    expect(ringOf(run.world.map)).toEqual([]);
    expect(eventsOf(run)).toEqual([`TOKEN_REMOVED ${HAND}`, `TOKEN_MOVED ${HERO}`]);
  });
});

it('REQ-TOOL-19 the croupier imports no ring, tool or tool ring code', () => {
  const source = readFileSync(new URL('./croupier.ts', import.meta.url), 'utf8');
  const imports = ts.preProcessFile(source).importedFiles.map(({ fileName }) => fileName);
  expect(imports).toContain('./actor-stand');
  expect(imports.filter((name) => /(^|\/)(ring|tools)\/|tool-ring/.test(name))).toEqual([]);
});

describe('REQ-TOOL-20 a refused move leaves the hero and the tool in place', () => {
  function expectNothingMoved(run: WorldRun, refusedMove: () => void) {
    const before = { hero: heroCellOf(run.world), ring: ringOf(run.world.map) };
    expect(before.ring).toHaveLength(1);
    eventsOf(run);
    refusedMove();
    expect({ hero: heroCellOf(run.world), ring: ringOf(run.world.map) }).toEqual(before);
    expect(eventsOf(run)).toEqual([]);
  }

  it('REQ-TOOL-20 a crossing away from an exit is refused', () => {
    const { run } = game();
    const cell = getHexNeighbors(heroCellOf(run.world)!).find((hex) => run.world.map.tileAt(hex))!;
    put(run, HAND, cell);
    expectNothingMoved(run, () => {
      expect(travelWorld(run, { kind: 'exit' })).toMatchObject({ ok: false });
    });
  });

  it('REQ-TOOL-20 a transfer onto a taken cell of the same board is refused', () => {
    const run = scene();
    put(run, HAND, FIRST);
    putObject(run.world, at(5), HEXOBJECT_KEYS.ROCK);
    expectNothingMoved(run, () => {
      expect(() => teleportHero(run.world, at(5))).toThrow(HeroPlacementRefusedError);
    });
  });

  it('REQ-TOOL-20 a transfer onto a taken cell of another board is refused', () => {
    const run = scene();
    put(run, HAND, FIRST);
    const other = testBoard(
      { id: 'other', width: 3, height: 3 },
      GameBoards.ofBoard(run.world.map),
    );
    putObject({ ...run.world, map: other }, at(1, 1), HEXOBJECT_KEYS.ROCK);
    expectNothingMoved(run, () => {
      expect(() => moveHero({ map: other }, { id: HERO, sight: NO_GEAR }, at(1, 1))).toThrow(
        HeroPlacementRefusedError,
      );
    });
    expect(heroCellOf({ map: other })).toBeNull();
  });
});
