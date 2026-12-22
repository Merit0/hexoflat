import { describe, expect, it } from 'vitest';
import { seekerReturn } from './seeker-actions';
import { followTruth, startQuest } from './seeker-test-setup';

function atChest(seed: string) {
  const state = startQuest('seeker-1', seed);
  return { state, end: followTruth(state, 10) };
}

describe('QC1 characterization: what the quest chest kept and what the loot adapter changed', () => {
  it('RETURN is refused while still walking', () => {
    const { end } = atChest('char-d');
    expect(seekerReturn(end.progress, end.run)).toMatchObject({ reason: 'WRONG_PHASE' });
  });
});
