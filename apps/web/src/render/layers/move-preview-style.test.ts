import { describe, expect, it } from 'vitest';
import { dashedHexOutline, movePreviewStyle } from './move-preview-style';

describe('the look of the move preview', () => {
  const walk = movePreviewStyle({ reachable: true, effort: false });
  const effort = movePreviewStyle({ reachable: true, effort: true });
  const refused = movePreviewStyle({ reachable: false, effort: false });

  it('an effort step has the reachable colour and a dashed outline', () => {
    expect(effort).toEqual({ ...walk, dashed: true });
    expect(walk.dashed).toBe(false);
  });

  it('an unreachable hex has another colour and never a dashed outline', () => {
    expect(refused.color).not.toBe(walk.color);
    expect(refused.dashed).toBe(false);
    expect(movePreviewStyle({ reachable: false, effort: true })).toEqual(refused);
  });

  it('the outline is made of separate dashes inside the hex box', () => {
    const dashes = dashedHexOutline(100, 80);
    expect(dashes).toHaveLength(24);
    dashes.forEach(({ from, to }, i) => {
      const next = dashes[(i + 1) % dashes.length].from;
      expect(to).not.toEqual(next);
      expect(from).not.toEqual(to);
      for (const { x, y } of [from, to]) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(100);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(80);
      }
    });
  });
});
