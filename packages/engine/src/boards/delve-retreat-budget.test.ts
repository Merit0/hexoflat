import { describe, expect, it } from 'vitest';
import { measureDelveRetreats } from '../delves/delve-retreat-budget';

describe('REQ-DELVE-019 the novice can visit every entrance and retreat', () => {
  it.skip('every profile round trip costs at most 50 Will @needs-tokens:drawn', () => {
    for (const { will } of measureDelveRetreats()) expect(will).toBeLessThanOrEqual(50);
  });
});
