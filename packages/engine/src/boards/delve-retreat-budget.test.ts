import { describe, expect, it } from 'vitest';
import { measureDelveRetreats } from '../delves/delve-retreat-budget';

const retreats = measureDelveRetreats();

describe('REQ-DELVE-019 the novice can visit every entrance and retreat', () => {
  it.each(retreats)('$profileId round trip costs at most 50 Will', ({ will }) => {
    expect(will).toBeLessThanOrEqual(50);
  });
});
