import { expect, it } from 'vitest';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { DELVE_PROFILES } from '../content/delves';
import { delveLevelBoard, delveLevelSeed } from '../delves/delve-levels';
import { measureDelveEntry } from '../delves/measure-delve-entry';
import { objectDestinationAction } from '../map/object-transition';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { getHexNeighbors } from '../utils/hex-utils';
import { projectWorldForClient } from './client-projection';
import { inside } from './delve-world-test-setup';
import { deserializeWorld, serializeWorld } from './server-world';
import { stepWorld } from './world-commands';

it('REQ-DELVE-012 follows a numbered route on the held map and reveals its descent', () => {
  let { run } = inside();
  const puzzle = run.world.entryPuzzle!;
  const projected = projectWorldForClient(serializeWorld(run.world));
  expect(projected).not.toHaveProperty('entryPuzzle');
  expect(projected.map.tiles.some((tile) => tile.hiddenObject)).toBe(false);
  expect(
    projected.map.tiles.some(({ hexobject }) => objectDestinationAction(hexobject, 'QUEST')),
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
      tiles.some(({ hexobject }) => hexobject?.hexobjectKey === HEXOBJECT_KEYS.DELVE_DESCENT),
    ).toBe(false);
    const outcome = stepWorld(run, target);
    if (!outcome.ok) throw new Error(outcome.code);
    run = {
      ...run,
      world: deserializeWorld(serializeWorld(outcome.world), 0),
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
      ({ hexobject }) => hexobject?.hexobjectKey === HEXOBJECT_KEYS.DELVE_DESCENT,
    ),
  ).toMatchObject({ isRevealed: true });
});

it('REQ-DELVE-012 keeps the current clue when a hero takes a wrong step', () => {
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

it.each(DELVE_PROFILES)(
  'REQ-DELVE-012 $id generates a secret path from each arrival on 500 seeds',
  (profile) => {
    const { recipe, params } = delveLevelBoard(profile, 'entry');
    for (let index = 0; index < 500; index += 1) {
      const seed = `secret-path-check:${index}`;
      const board = runBoardPipeline(recipe, { seed: delveLevelSeed(seed, 0), params });
      const { legs } = measureDelveEntry(board, profile, seed, 0);
      expect(legs.length, seed).toBeGreaterThan(0);
      expect(
        legs.every(({ steps }) => steps >= profile.entryPuzzle.hintSteps + 2),
        seed,
      ).toBe(true);
    }
  },
);
