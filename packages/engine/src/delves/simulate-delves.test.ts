import { describe, expect, it } from 'vitest';
import { DELVE_PROFILES } from '../content/delves';
import { simulateDelves } from './simulate-delves';

describe('the delve simulator', () => {
  it.skip('reproduces statistics for the same profile, seed and number of openings', () => {
    const id = DELVE_PROFILES[0].id;
    const options = { seeds: 12, seed: 'deterministic-delves' };
    expect(simulateDelves(id, options)).toEqual(simulateDelves(id, options));
  });

  it.skip.each(DELVE_PROFILES)(
    'counts all generated levels and reports the REQ-DELVE-019 diagnostic for $id',
    ({ id }) => {
      const report = simulateDelves(id, { seeds: 12 });
      expect(report.levelCounts.reduce((sum, row) => sum + row.delves, 0)).toBe(report.seeds);
      expect(report.levels.reduce((sum, row) => sum + row.boards, 0)).toBe(
        report.levelCounts.reduce((sum, row) => sum + row.levels * row.delves, 0),
      );
      expect(report.treasure.keys).toBe(report.treasure.guardedChests);
      expect(report.novice.budget).toBe(50);
      expect(report.novice.target).toBe(0.8);
      expect(report.novice.share).toBe(report.novice.completed / report.seeds);
      expect(report.proposal.willTarget[0]).toBeLessThanOrEqual(report.totalWill.min);
      expect(report.proposal.willTarget[1]).toBeGreaterThanOrEqual(report.totalWill.max);
    },
  );

  it.skip.each(DELVE_PROFILES)(
    'REQ-DELVE-018 $id stays within the profile willTarget on 500 seeds',
    ({ id }) => {
      const report = simulateDelves(id, { seeds: 500 });
      expect(report.current.withinTarget).toBe(report.seeds);
    },
  );

  it.skip.each([
    {
      id: 'silesia-cave-north',
      seed: 'delve-a5-verification-2026-11-29',
      opening: 896,
      maxWill: 92,
    },
    {
      id: 'silesia-cave-south',
      seed: 'delve-a5-verification-2026-11-29',
      opening: 681,
      maxWill: 147,
    },
  ])(
    'REQ-DELVE-018 $id covers the calibrated outlier through opening $opening',
    ({ id, seed, opening, maxWill }) => {
      const report = simulateDelves(id, { seed, seeds: opening });
      expect(report.totalWill.max).toBe(maxWill);
      expect(report.current.withinTarget).toBe(opening);
    },
  );
});
