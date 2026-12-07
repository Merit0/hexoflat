import { describe, expect, it } from 'vitest';
import { JOURNEY_SCENARIOS } from './journey-scenarios-test-setup';

describe('REQ-JR-01 every board change lands on the same board, cell and side effects', () => {
  for (const { name, play } of JOURNEY_SCENARIOS)
    it(`REQ-JR-01 ${name}`, () => {
      expect(play().rows).toMatchSnapshot();
    });
});
