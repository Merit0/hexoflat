import { describe, expect, it } from 'vitest';
import { emptyInventoryState } from '../inventory/inventory-state';
import { coordinateKey, offsetToAxial } from '../utils/hex-utils';
import { floorKeys, positionOf } from './quest-state';
import { enterQuest } from './seeker-actions';
import { seekerGround } from './seeker-board-tokens';
import { questLootNeighbours } from './seeker-chest';
import { SEEKER_CARDS } from './seeker-content';
import { SEEKER_CATALOGUE } from './seeker-quests';
import { followTruth, must, openChestOf, seekerProgress } from './seeker-test-setup';
import { createTreasureField } from './treasure-field-test-setup';

function fieldRun(id: string, seed: string) {
  const field = createTreasureField(seed);
  const entered = must(
    enterQuest(seekerProgress(id), {
      questId: id,
      catalogue: SEEKER_CATALOGUE,
      seed,
      board: field,
      start: field.start,
      atBoard: true,
      hasRun: false,
    }),
  );
  const steps = SEEKER_CARDS.find((card) => card.id === id)!.params.steps;
  const start = { progress: entered.progress, run: entered.run, board: field };
  return { start, end: followTruth(start, steps) };
}

const keyOf = (item: { hex: { columnIndex: number; rowIndex: number } }) => coordinateKey(item.hex);

describe('REQ-QST-031 the chest always has room on real fields', () => {
  for (const card of SEEKER_CARDS) {
    it(`${card.id}: 500 seeds, at least 3 free neighbours, nothing on the chest, E or off the field`, () => {
      for (let i = 0; i < 500; i += 1) {
        const { start, end } = fieldRun(card.id, `sweep-${card.id}-${i}`);
        const run = end.run;
        expect(run.chest?.kind, `seed ${i}`).toBe('real');
        const target = offsetToAxial(run.chest!.hex);
        const free = questLootNeighbours(run, start.board, target).filter((n) => n.free);
        expect(free.length, `seed ${i}`).toBeGreaterThanOrEqual(3);
        must(openChestOf(start, end, emptyInventoryState('hero-1'), card.params.chestLootTableId));
        const floor = floorKeys(start.board);
        const entry = coordinateKey(positionOf(run));
        for (const item of seekerGround(start.board)) {
          expect(floor.has(keyOf(item))).toBe(true);
          expect(keyOf(item)).not.toBe(entry);
          expect(keyOf(item)).not.toBe(coordinateKey(run.chest!.hex));
        }
      }
    });
  }
});
