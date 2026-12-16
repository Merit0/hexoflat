import { expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { inside } from '../world/delve-world-test-setup';
import { showSecretPathNumbers } from './secret-path';
import { putTestToken } from '../world/game-boards-test-setup';

it.skip('REQ-GEN-FOG-02 a token on the next trail hex leaves every shown choice with a number', () => {
  const { run } = inside();
  const puzzle = run.world.entryPuzzle!;
  const next = coordinateKey(puzzle.trail[puzzle.solved]);
  const tile = run.world.map.tiles.find(({ coordinates }) => coordinateKey(coordinates) === next)!;
  putTestToken(
    run.world.map,
    tile,
    HexObjectFactory.create(run.world.map.mintTokenId(), HEXOBJECT_KEYS.LONE_SKELETON),
  );
  showSecretPathNumbers(run.world.map, puzzle, run.world.worldSeed);
  const shown = run.world.map.tiles.flatMap(({ secretPathNumber }) =>
    secretPathNumber ? [secretPathNumber.value] : [],
  );
  expect(shown.length).toBeGreaterThan(0);
  expect(shown.every((value) => Number.isInteger(value))).toBe(true);
});
