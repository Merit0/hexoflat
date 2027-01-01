import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { contentKey } from '../content/content-keys';
import { BOARD_MODELS } from '../content/boards/models';
import { DELVE_PROFILES, type DelveProfile } from '../content/delves';
import { delveProfileProblems } from '../content/delves/validate-delves';
import { HEXOBJECT_KEYS as K } from '../registry/hexobjects-registry';

const recipes = {
  'audit-entry': { ...BOARD_MODELS['delve-entry'], id: 'audit-entry' },
  'audit-cave': { ...BOARD_MODELS['delve-cave'], id: 'audit-cave' },
  'audit-boss': { ...BOARD_MODELS['cave-boss'], id: 'audit-boss' },
};

const profile: DelveProfile = {
  ...DELVE_PROFILES[0],
  id: 'audit-delve',
  entryRecipe: 'audit-entry',
  caveRecipe: 'audit-cave',
  bossRecipe: 'audit-boss',
  caveLevels: [1, 1],
  boundary: undefined,
  chestChance: '1/1',
  guardedChestChance: '1/1',
  squads: [{ squad: contentKey('archer-watch'), spot: 'deep', minSteps: 3, guardsChest: true }],
};

describe('a data-defined delve on another surface', () => {
  beforeEach(() => Object.assign(BOARD_MODELS, recipes));
  afterEach(() => {
    for (const id of Object.keys(recipes)) delete BOARD_MODELS[id];
  });

  it('REQ-DELVE-001 validates all three recipe references and rejects two chest guards', () => {
    expect(delveProfileProblems(profile)).toEqual([]);
    const first = profile.squads[0];
    expect(
      delveProfileProblems({
        ...profile,
        squads: [first, { ...first, squad: K.LONE_SKELETON }],
      }).join(),
    ).toContain('only one squad can guard the chest');
    expect(delveProfileProblems({ ...profile, entryRecipe: 'missing-entry' })).toEqual([
      'unknown recipe "missing-entry"',
    ]);
  });
});
