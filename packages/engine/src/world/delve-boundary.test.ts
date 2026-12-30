import { describe, expect, it } from 'vitest';
import { canEnter, HERO_ARRIVAL, terrainPassable } from './cell-entry';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { DELVE_PROFILES } from '../content/delves';
import { delveGenerationSchema } from '../delves/delve-generation';
import type { DelveLevelKind } from '../delves/delve-levels';
import {
  emptyDelves,
  enterDelveLevel,
  openDelve,
  type DelveRecord,
  type DelvesState,
} from '../delves/delve-record';
import { isEnterableTile } from '../hero-movement/move-planner';
import { harvest, offeredTo, toolRun } from '../token-interaction/harvest-test-setup';
import { EHexActionType } from '../enums/hex-action-type';
import {
  coordinateKey,
  getHexNeighbors,
  hexDistance,
  parseCoordinateKey,
} from '../utils/hex-utils';
import { collectTop, mineTop, withItemsOnly } from './boulder-stack-test-setup';
import { projectWorldForClient, projectWorldSnapshot } from './client-projection';
import { createDelveWorld } from './delve-world';
import { idsAt } from './drawn-token-test-setup';
import { exploreBoard, exploreCells } from './exploration-test-setup';
import { productionGame } from './game-boards-test-setup';
import { moveHero } from './hero-presence';
import { teleportHero } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { storedBoardOf } from './saved-board-test-setup';
import { clientWorldSnapshotSchema, type ServerWorld } from './server-world';
import { deserializeWorldDocument } from './static-board-document';
import { boardCellsWithTokens, tokenOnBoard, tokensOnBoard } from './token-commands';
import { drawnChangesToSave } from './token-layout';
import { TokenRegistry } from './token-registry';

const HERO = 'hero-1';
const SEEDS = 8;

function opened(secret: string, profile = DELVE_PROFILES[0], before = emptyDelves()) {
  return openDelve(before, { heroId: HERO, entranceId: 'silesia.10:3', secret, profile });
}

function entered(record: DelveRecord): ServerWorld {
  const world = createDelveWorld(record, HERO, NO_GEAR, productionGame());
  moveHero(world, { id: HERO, sight: NO_GEAR }, world.returnHex!);
  return world;
}

function levelsOf(secret: string, profile = DELVE_PROFILES[0]) {
  const start = opened(secret, profile);
  let { record }: { record: DelveRecord } = start;
  let { delves }: { delves: DelvesState } = start;
  return start.record.levels.map(({ index, kind }): [DelveLevelKind, DelveRecord] => {
    if (index > 0) ({ delves, record } = enterDelveLevel(delves, record, { heroId: HERO, index }));
    return [kind, record];
  });
}

const wallsOf = ({ map }: ServerWorld) =>
  map.cells
    .filter(({ cellType }) => cellType === 'mountain')
    .map(({ coordinates }) => coordinateKey(coordinates));
const stacksOf = ({ map }: ServerWorld) =>
  [...TokenRegistry.required(map).stacksOn(map)].map(
    ([at, tokens]) => [at, tokens.map(({ id, twoSided }) => ({ id, twoSided }))] as const,
  );
const reload = (world: ServerWorld) =>
  deserializeWorldDocument(storedBoardOf(world), { sight: NO_GEAR, game: productionGame() });
const exitCell = ({ map }: ServerWorld) =>
  map.cells.find(({ coordinates }) =>
    TokenRegistry.required(map)
      .stackAt(map, coordinates)
      .some(({ hexobjectKey }) => hexobjectKey === 'cave-exit'),
  )!;

function isOpenFloor({ map }: ServerWorld, at: IHexCoordinates): boolean {
  return canEnter(map.tileAt(at), HERO_ARRIVAL, boardCellsWithTokens(map));
}

function besideWall(secret = 'mine'): { world: ServerWorld; cell: string; beside: string } {
  const world = entered(opened(secret).record);
  const [cell] = wallsOf(world);
  const floor = getHexNeighbors(parseCoordinateKey(cell)).find((at) => isOpenFloor(world, at))!;
  teleportHero(world, floor);
  exploreCells(world.map, parseCoordinateKey(cell));
  return { world: withItemsOnly(world, cell), cell, beside: coordinateKey(floor) };
}

function back(loaded: ServerWorld, { worldSeed }: ServerWorld): ServerWorld {
  return { ...loaded, worldSeed };
}

describe('the boundary of a new delve level', () => {
  it.each(DELVE_PROFILES.map((profile) => [profile.id, profile] as const))(
    'REQ-DB-006 REQ-DB-007 REQ-DB-009 REQ-DB-010 %s: five boulders on each wall and none elsewhere',
    (_id, profile) => {
      for (let n = 0; n < SEEDS; n += 1)
        for (const [kind, record] of levelsOf(`fill-${n}`, profile)) {
          const label = `${n} ${kind}`;
          const world = entered(record);
          const boulders = tokensOnBoard(world.map).filter(
            ({ hexobjectKey }) => hexobjectKey === 'boulder',
          );
          const walls = wallsOf(world);
          expect(walls.length, label).toBeGreaterThan(0);
          for (const cell of walls) expect(idsAt(world, cell), label).toHaveLength(5);
          expect(boulders, label).toHaveLength(walls.length * 5);
          expect(new Set(boulders.map(({ id }) => id)).size, label).toBe(boulders.length);

          const exit = exitCell(world);
          expect(terrainPassable(exit), label).toBe(true);
          expect(idsAt(world, coordinateKey(exit.coordinates)), label).toHaveLength(1);
          expect(hexDistance(world.returnHex!, exit.coordinates), label).toBe(1);
          expect(terrainPassable(world.map.tileAt(world.returnHex!)!), label).toBe(true);
        }
    },
  );

  it('REQ-DB-008 the same record gives the same board, tokens and arrival', () => {
    const { record } = opened('same');
    const [first, second] = [entered(record), entered(record)];
    expect(second.map.toJSON()).toEqual(first.map.toJSON());
    expect(stacksOf(second)).toEqual(stacksOf(first));
    expect(second.returnHex).toEqual(first.returnHex);
  });

  it('REQ-DB-020 a new opening has its own tokens and keeps no loss of the first one', () => {
    const start = opened('again');
    const first = entered(start.record);
    const [cell] = wallsOf(first);
    const second = entered(opened('again', undefined, { ...start.delves, records: {} }).record);
    const ids = new Set(tokensOnBoard(first.map).map(({ id }) => id));
    const boulders = wallsOf(second).flatMap((at) => idsAt(second, at));
    expect(idsAt(first, cell)).toHaveLength(5);
    expect(boulders.filter((id) => ids.has(id))).toEqual([]);
    expect(boulders).toHaveLength(wallsOf(second).length * 5);
  });

  it('REQ-DB-029 an active run keeps the boundary it was opened with', () => {
    const profile = { ...DELVE_PROFILES[1], boundary: { hexobjectKey: 'boulder', instances: 2 } };
    const { record } = opened('pinned', profile as (typeof DELVE_PROFILES)[number]);
    const stored = delveGenerationSchema.parse(JSON.parse(JSON.stringify(record.generation)));
    const world = entered({ ...record, generation: stored });
    for (const cell of wallsOf(world)) expect(idsAt(world, cell)).toHaveLength(2);
  });

  it('REQ-DB-002 a profile without a boundary builds bare walls', () => {
    const { record } = opened('bare', { ...DELVE_PROFILES[0], boundary: undefined });
    const world = entered(record);
    expect(wallsOf(world).length).toBeGreaterThan(0);
    expect(
      tokensOnBoard(world.map)
        .map(({ hexobjectKey }) => hexobjectKey)
        .sort(),
    ).toEqual(['cave-exit', 'hero']);
  });
});

describe('mining the boundary', () => {
  it('REQ-DB-013 REQ-DB-014 MINE costs 2 Will and turns only the top boulder', () => {
    const { world, cell } = besideWall();
    const ids = idsAt(world, cell);
    const { run, pickaxe, axe } = toolRun(world);
    expect(offeredTo(run, ids[4])).toEqual([[pickaxe, 'MINE']]);
    expect(offeredTo(run, ids[3])).toEqual([]);
    expect(harvest(run, pickaxe, ids[3], EHexActionType.MINE)).toMatchObject({ ok: false });
    expect(harvest(run, axe, ids[4], EHexActionType.MINE)).toMatchObject({ ok: false });

    const will = run.progress.knowledge.current;
    const { top, mined } = mineTop(world, cell);

    expect(top).toBe(ids[4]);
    expect(mined.progress.knowledge.current).toBe(will - 2);
    expect(idsAt(world, cell)).toEqual(ids);
    expect(tokenOnBoard(world.map, top)?.twoSided?.activeFace).toBe('BACK');
    for (const id of ids.slice(0, 4))
      expect(tokenOnBoard(world.map, id)?.twoSided).toEqual({ activeFace: 'FRONT' });
  });

  it('REQ-DB-015 REQ-DB-016 REQ-DB-017 REQ-DB-019 each loss survives two reloads and the wall never opens', () => {
    const start = besideWall();
    const { cell } = start;
    let { world } = start;
    const others = wallsOf(world).filter((at) => at !== cell);
    for (let left = 4; left >= 0; left -= 1) {
      collectTop(world, cell);
      world = back(reload(reload(world)), world);
      expect(idsAt(world, cell)).toHaveLength(left);
      expect(world.map.tileAt(parseCoordinateKey(cell))?.cellType).toBe('mountain');
      expect(isEnterableTile(world.map, parseCoordinateKey(cell))).toBe(false);
      for (const at of others) expect(idsAt(world, at)).toHaveLength(5);
    }
  });

  it('REQ-DB-018 a revealed item that nobody took is the same after a reload', () => {
    const { world, cell } = besideWall();
    const { top } = mineTop(world, cell);
    const before = tokenOnBoard(world.map, top);
    const loaded = reload(reload(world));
    expect(tokenOnBoard(loaded.map, top)).toEqual(before);
    expect(stacksOf(loaded)).toEqual(stacksOf(world));
  });

  it('REQ-DB-028 the save holds the stacks and no drawn token change', () => {
    const { world, cell } = besideWall();
    collectTop(world, cell);
    const saved = storedBoardOf(world);
    expect(drawnChangesToSave(world.map)).toBeNull();
    expect(saved.drawnChanges).toEqual([]);
    expect(saved.stacks.find(({ at }) => coordinateKey(at) === cell)?.tokens).toHaveLength(4);
  });
});

describe('what the client gets of the boundary', () => {
  const served = (world: ServerWorld) =>
    clientWorldSnapshotSchema.parse(
      JSON.parse(JSON.stringify(projectWorldSnapshot(world, 'PLAYER', []))),
    );

  it('REQ-DB-021 a hidden wall sends no terrain and no boulder', () => {
    const world = entered(opened('fog', DELVE_PROFILES[2]).record);
    const { cells, tokens } = served(world);
    const shown = new Set(
      cells.flatMap(({ kind, coordinates }) =>
        kind === 'revealed' ? [coordinateKey(coordinates)] : [],
      ),
    );
    expect(shown.size).toBeLessThan(cells.length);
    expect(tokens.every(({ coordinates }) => shown.has(coordinateKey(coordinates)))).toBe(true);
    expect(cells.filter(({ kind }) => kind === 'hidden').every((c) => !('cellType' in c))).toBe(
      true,
    );
  });

  it('REQ-DB-021 a walk of exploration survives a reload and a found stack shows its real size', () => {
    const { world, cell } = besideWall();
    collectTop(world, cell);
    const loaded = served(reload(world));
    expect(loaded.cells).toEqual(served(world).cells);
    expect(
      loaded.tokens.filter(({ coordinates }) => coordinateKey(coordinates) === cell),
    ).toHaveLength(4);
  });

  it('REQ-DB-023 the descriptor names only the kind of the boundary, also after a reload', () => {
    const world = entered(opened('view').record);
    exploreBoard(world.map);
    for (const view of [world, reload(world)]) {
      const { descriptor } = projectWorldForClient(view, 'PLAYER');
      expect(descriptor).toMatchObject({ params: { tier: 1, boundaryKind: 'boulder' } });
      expect(JSON.stringify(descriptor)).not.toMatch(/instances|seed|squad|outcome/);
    }
  });
});
