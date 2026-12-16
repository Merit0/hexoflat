import { describe, expect, it } from 'vitest';
import { normalizeTokenIds } from '../boards/token-ids-test-setup';
import { JOURNEY_SCENARIOS } from './journey-scenarios-test-setup';

describe('REQ-JR-01 every board change lands on the same board, cell and side effects', () => {
  for (const { name, play } of JOURNEY_SCENARIOS)
    it.skip(`REQ-JR-01 ${name}`, () => {
      expect(normalizeTokenIds(play().rows)).toMatchSnapshot();
    });
});
