import { expect, it } from 'vitest';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { EHexActionType } from '../enums/hex-action-type';
import { grantToDraft } from '../inventory/apply-stock';
import { canEnter, HERO_STEP } from '../boards/board-queries';
import { findShortestPath } from '../hero-movement/pathfinding-service';
import { DELVE_PROFILES } from '../content/delves';
import { delveLevelBoard, delveLevelSeed } from '../delves/delve-levels';
import { delveStatus } from '../delves/delve-record';
import { measureDelveEntry } from '../delves/measure-delve-entry';
import { objectDestinationAction } from '../map/object-transition';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { asSquad } from '../squads/squad-state';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { projectWorldForClient } from './client-projection';
import { inside, travel } from './delve-world-test-setup';
import { deserializeWorld, serializeWorld } from './server-world';
import { enterPortalWorld, openPortalWorld } from './portal-world';
import type { TravelRun } from './travel-types';
import { actWorld, stepWorld } from './world-commands';
import { testGame } from './game-boards-test-setup';
import { boardCellsWithTokens, tokenIdOn, tokenOn } from './token-commands';
import { withTestHeroBack } from './hero-presence-test-setup';
import { servedHidden, servedTop } from './served-tile-test-setup';

it.skip('REQ-DELVE-012 follows a numbered route on the held map and reveals its descent', () => {
  let { run } = inside();
  const puzzle = run.world.entryPuzzle!;
  const projected = projectWorldForClient(serializeWorld(run.world), 'PLAYER');
  expect(projected).not.toHaveProperty('entryPuzzle');
  expect(projected.map.tiles.some((tile) => servedHidden(tile))).toBe(false);
  expect(
    projected.map.tiles.some((tile) => objectDestinationAction(servedTop(tile), 'QUEST')),
  ).toBe(false);
  expect(projected.map.tiles.some(({ isRevealed }) => !isRevealed)).toBe(true);

  for (const [index, target] of puzzle.trail.entries()) {
    const tiles = run.world.map.tiles;
    const label = tiles.find(
      ({ coordinates }) =>
        coordinates.columnIndex === target.columnIndex && coordinates.rowIndex === target.rowIndex,
    )?.secretPathNumber;
    expect(label).toEqual({ value: puzzle.terms[index], hint: index < puzzle.hintSteps });
    expect(
      tiles.some(
        (tile) => tokenOn(run.world.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.DELVE_DESCENT,
      ),
    ).toBe(false);
    const outcome = stepWorld(run, target);
    if (!outcome.ok) throw new Error(outcome.code);
    run = {
      ...run,
      world: withTestHeroBack(deserializeWorld(serializeWorld(outcome.world), 0, testGame())),
      progress: outcome.progress,
    };
    expect(run.world.entryPuzzle?.solved).toBe(index + 1);
    expect(run.world.mapId).toBe(projected.mapId);
    if (index === puzzle.trail.length - 1)
      expect(outcome.events).toContainEqual({
        type: 'EFFECT_APPLIED',
        payload: { effectId: 'reveal-object', target: puzzle.descent },
      });
  }
  expect(
    run.world.map.tiles.find(
      (tile) => tokenOn(run.world.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.DELVE_DESCENT,
    ),
  ).toMatchObject({ isRevealed: true });
});

it.skip('REQ-DELVE-012 keeps the current clue when a hero steps away during the guided part', () => {
  const { run } = inside();
  const puzzle = run.world.entryPuzzle!;
  const neighbors = getHexNeighbors(puzzle.origin);
  const decoy = run.world.map.tiles.find(
    ({ coordinates, secretPathNumber }) =>
      secretPathNumber &&
      !secretPathNumber.hint &&
      neighbors.some(
        (hex) =>
          hex.columnIndex === coordinates.columnIndex && hex.rowIndex === coordinates.rowIndex,
      ),
  )!;
  const wrong = stepWorld(run, decoy.coordinates);
  if (!wrong.ok) throw new Error(wrong.code);
  expect(wrong.world.entryPuzzle?.solved).toBe(0);
  const back = stepWorld({ ...run, world: wrong.world, progress: wrong.progress }, puzzle.origin);
  if (!back.ok) throw new Error(back.code);
  const correct = stepWorld(
    { ...run, world: back.world, progress: back.progress },
    puzzle.trail[0],
  );
  expect(correct).toMatchObject({ ok: true, world: { entryPuzzle: { solved: 1 } } });
});

function advance(run: TravelRun, target: NonNullable<TravelRun['world']['heroCoordinates']>) {
  const step = stepWorld(run, target);
  if (!step.ok) throw new Error(step.code);
  return { ...run, world: step.world, progress: step.progress };
}

function numberedChoice(run: TravelRun, exclude?: number) {
  const near = new Set(getHexNeighbors(run.world.heroCoordinates!).map(coordinateKey));
  return run.world.map.tiles.find(
    ({ coordinates, secretPathNumber }) =>
      near.has(coordinateKey(coordinates)) &&
      !!secretPathNumber &&
      !secretPathNumber.hint &&
      secretPathNumber.value !== exclude,
  );
}

function failPath(failureEnemy: THexobjectKey = HEXOBJECT_KEYS.LONE_SKELETON) {
  const fixture = inside();
  let { run } = fixture;
  const generation = run.progress.delves!.records[fixture.gate.id].generation;
  generation.entryPuzzle = { ...generation.entryPuzzle, failureEnemy };
  const puzzle = run.world.entryPuzzle!;
  for (const target of puzzle.trail.slice(0, puzzle.hintSteps)) run = advance(run, target);
  let enteredWrong = false;
  for (let index = puzzle.hintSteps; index < puzzle.trail.length; index += 1) {
    expect(run.world.map.tiles.some((tile) => asSquad(tokenOn(run.world.map, tile)))).toBe(false);
    const wrong = numberedChoice(run, enteredWrong ? undefined : puzzle.terms[index]);
    run = advance(run, wrong?.coordinates ?? puzzle.trail[index]);
    if (!enteredWrong && wrong)
      run.world = withTestHeroBack(
        deserializeWorld(serializeWorld(run.world), run.now, testGame()),
      );
    enteredWrong ||= !!wrong;
  }
  expect(enteredWrong).toBe(true);
  const world = withTestHeroBack(deserializeWorld(serializeWorld(run.world), run.now, testGame()));
  const enemy = world.map.tiles.find(
    (tile) => tokenOn(world.map, tile)?.hexobjectKey === failureEnemy,
  )!;
  expect({ isRevealed: enemy.isRevealed, hexobject: tokenOn(world.map, enemy) }).toMatchObject({
    isRevealed: true,
    hexobject: { creature: { squad: { watcher: false } } },
  });
  expect(world.entryPuzzle?.lostTrail?.length).toBeGreaterThan(0);
  expect(world.engagement).toBeNull();
  expect(
    world.map.tiles.some(
      (tile) => tokenOn(world.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.DELVE_DESCENT,
    ),
  ).toBe(false);
  return { ...fixture, run: { ...run, world }, enemy };
}

it.skip('REQ-DELVE-012 a wrong guess leaves an optional enemy at the end and the gate closes until the next day', () => {
  const { run: failedRun, gate, enemy } = failPath();
  let run = failedRun;
  const projection = projectWorldForClient(serializeWorld(run.world), 'PLAYER');
  expect(
    servedTop(
      projection.map.tiles.find(
        ({ coordinates }) => coordinateKey(coordinates!) === coordinateKey(enemy.coordinates),
      ),
    ),
  ).toMatchObject({ creature: { visionRange: 0 } });
  const route = findShortestPath(
    run.world.map,
    run.world.heroCoordinates!,
    run.world.entryPuzzle!.origin,
  );
  expect(route).not.toBeNull();
  for (const target of route!.slice(1)) {
    run = advance(run, target);
    expect(run.world.engagement).toBeNull();
  }
  const exit = run.world.map.tiles.find(
    (tile) => tokenOn(run.world.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CAVE_EXIT,
  )!;
  const left = travel(run, exit.coordinates);
  expect(left.progress.delves?.records[gate.id]).toMatchObject({
    status: 'CLOSED',
    closedUntilDay: 2,
  });
  expect(delveStatus(left.progress.delves, gate.id, 1)).toBe('CLOSED');
  expect(delveStatus(left.progress.delves, gate.id, 2)).toBe('FREE');
  expect(left.events.find(({ type }) => type === 'DELVE_CLOSED')?.payload).toMatchObject({
    reason: 'PUZZLE_LOST',
  });
  expect(left.removed).toContain(run.world.mapId);
});

it.skip('REQ-GEN-KEY-04 the enemy placed on a lost secret path is the one the delve profile names', () => {
  const { run, gate } = inside();
  const pinned = run.progress.delves!.records[gate.id].generation.entryPuzzle;
  expect(pinned.failureEnemy).toBe(DELVE_PROFILES[0].entryPuzzle.failureEnemy);
  const { run: lost } = failPath(HEXOBJECT_KEYS.SKELETON_PACK);
  const placed = lost.world.map.tiles.filter((tile) => asSquad(tokenOn(lost.world.map, tile)));
  expect(placed.map((tile) => tokenOn(lost.world.map, tile)?.hexobjectKey)).toEqual([
    HEXOBJECT_KEYS.SKELETON_PACK,
  ]);
});

it.skip('REQ-DELVE-012 the failure enemy fights only after Attack', () => {
  const { run, enemy } = failPath();
  const attack = actWorld(run, {
    actionType: EHexActionType.ATTACK,
    coordinates: enemy.coordinates,
    heroId: run.heroId,
    toolKey: HEXOBJECT_KEYS.HAND,
    now: run.now,
  });
  if (!attack.ok) throw new Error(attack.code);
  expect(attack.world.engagement).toMatchObject({ ambush: false });
  expect(attack.events.map(({ type }) => type)).toContain('BATTLE_REQUESTED');
});

it.skip('REQ-DELVE-012 a Return Scroll from a lost path closes the entrance without a portal back', () => {
  const { run, gate } = failPath();
  run.progress.knowledge.skills = { a_crest: 1, a_teleport: 6 };
  const stock = { current: run.inventory, events: [] };
  grantToDraft(stock, HEXOBJECT_KEYS.RETURN_SCROLL, 1, 'dev');
  const target = getHexNeighbors(run.world.heroCoordinates!).find((at) =>
    run.world.map.tiles.some(
      (tile) =>
        coordinateKey(tile.coordinates) === coordinateKey(at) &&
        tokenIdOn(run.world.map, tile) === null &&
        canEnter(tile, HERO_STEP, boardCellsWithTokens(run.world.map)),
    ),
  )!;
  const opened = openPortalWorld({ ...run, inventory: stock.current }, target);
  if (!opened.ok) throw new Error(opened.code);
  const left = enterPortalWorld({ ...run, ...opened });
  expect(left).toMatchObject({
    ok: true,
    destination: { locationKey: 'camping' },
    progress: {
      portal: null,
      delves: { records: { [gate.id]: { status: 'CLOSED', closedUntilDay: 2 } } },
    },
    removed: [run.world.mapId],
  });
});

it.skip.each(DELVE_PROFILES)(
  'REQ-DELVE-012 $id generates a secret path from each arrival on 500 seeds',
  (profile) => {
    const { recipe, params } = delveLevelBoard(profile, 'entry');
    for (let index = 0; index < 500; index += 1) {
      const seed = `secret-path-check:${index}`;
      const board = runBoardPipeline(recipe, {
        boardId: recipe.id,
        seed: delveLevelSeed(seed, 0),
        params,
        game: testGame(),
      });
      const { legs } = measureDelveEntry(board, profile, seed, 0);
      expect(legs.length, seed).toBeGreaterThan(0);
      expect(
        legs.every(({ steps }) => steps >= profile.entryPuzzle.hintSteps + 2),
        seed,
      ).toBe(true);
    }
  },
);
