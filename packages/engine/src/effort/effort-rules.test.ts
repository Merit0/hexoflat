import { describe, expect, it } from 'vitest';
import { EFFORT_TABLE_RULES } from '../content/effort-rules.content';

describe('the table rules of an effort step', () => {
  it('says the rule in one sentence', () => {
    expect(EFFORT_TABLE_RULES.step).toBe(
      'With no Will left, draw an example card; a correct answer moves you one hex.',
    );
  });
});
