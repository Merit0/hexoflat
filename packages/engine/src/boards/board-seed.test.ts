import { describe, expect, it } from 'vitest';
import { attemptSeed } from './board-seed';

const ROOT = 'board-seed-root';

describe('attemptSeed', () => {
  it('is deterministic per attempt index', () => {
    expect(attemptSeed(ROOT, 3)).toBe(attemptSeed(ROOT, 3));
  });

  it('differs across attempt indices and board seeds without touching the board seed', () => {
    expect(attemptSeed(ROOT, 0)).not.toBe(attemptSeed(ROOT, 1));
    expect(attemptSeed(ROOT, 0)).not.toBe(attemptSeed('other-root', 0));
    expect(attemptSeed(ROOT, 0)).not.toBe(ROOT);
  });
});
