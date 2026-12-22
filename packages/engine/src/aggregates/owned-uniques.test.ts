import { describe, expect, it } from 'vitest';
import { AGGREGATES } from './registry';
import { emptyProgressState, progressStateSchema } from './progress-state';

const HERO = 'hero-1';

describe('progress.ownedUniques is removed (DA5a-2, Q5)', () => {
  it('declares progress schema version 18 without the field', () => {
    expect(AGGREGATES.progress.schemaVersion).toBe(18);
    expect(emptyProgressState(HERO)).not.toHaveProperty('ownedUniques');
    expect(
      progressStateSchema.safeParse({ ...emptyProgressState(HERO), ownedUniques: [] }).success,
    ).toBe(false);
  });
});
