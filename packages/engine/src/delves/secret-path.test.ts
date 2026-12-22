import { expect, it } from 'vitest';
import { coordinateKey } from '../utils/hex-utils';
import { testBoard } from '../world/game-boards-test-setup';
import { advanceSecretPath, createSecretPath, offerSecretPathChoices } from './secret-path';
import { DELVE_PROFILES } from '../content/delves';

const ORIGIN = { columnIndex: 1, rowIndex: 1 };
const DESCENT = { columnIndex: 9, rowIndex: 9 };
const SETTINGS = { ...DELVE_PROFILES[0].entryPuzzle, hintSteps: 1 };

function openPath(seed: string) {
  const map = testBoard({ id: 'secret-path', width: 11, height: 11 });
  for (const tile of map.cells) tile.isRevealed = true;
  const puzzle = createSecretPath(map, ORIGIN, DESCENT, SETTINGS, seed)!;
  return { map, puzzle: offerSecretPathChoices(map, puzzle, seed) };
}

function wrongHex(puzzle: ReturnType<typeof openPath>['puzzle']) {
  const right = coordinateKey(puzzle.trail[puzzle.solved]);
  return puzzle.choices.find(({ hex }) => coordinateKey(hex) !== right)!;
}

it('REQ-DELVE-012 the puzzle offers one number per open hex and the true term on the trail', () => {
  const { puzzle } = openPath('offer');

  expect(puzzle.choices).toContainEqual({ hex: puzzle.trail[0], number: puzzle.terms[0] });
  expect(new Set(puzzle.choices.map(({ number }) => number)).size).toBe(puzzle.choices.length);
});

it('REQ-DELVE-012 a wrong hex counts as a loss only after the guided steps', () => {
  const { map, puzzle } = openPath('loss');
  expect(advanceSecretPath(puzzle, ORIGIN, wrongHex(puzzle).hex)).toBe(puzzle);

  const guided = puzzle.trail.slice(0, puzzle.hintSteps);
  let solved = puzzle;
  let from = ORIGIN;
  for (const target of guided) {
    solved = offerSecretPathChoices(map, advanceSecretPath(solved, from, target), 'loss');
    from = target;
  }
  const wrong = wrongHex(solved);

  expect(advanceSecretPath(solved, from, wrong.hex).lostTrail).toEqual([wrong]);
});
