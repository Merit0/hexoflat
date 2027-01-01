import { describe, expect, it } from 'vitest';
import { EDimension } from '../../dimensions/dimensions';
import { SILESIA_BOARD } from '../boards/static/silesia';
import type { StaticBoardDrawing } from '../boards/schemas';
import { validateContent } from '../validate-content';
import { DELVE_PROFILES, DelveProfileSchema, delveProfileOf, MAX_DELVE_WILL } from '.';
import {
  DELVE_LOCATION,
  isSurfaceLocation,
  SURFACE_LOCATION_KEYS,
} from '../../registry/location-key';
import {
  delveContentFailures,
  delveEntranceProblems,
  delveProfileProblems,
} from './validate-delves';

const VALID = DELVE_PROFILES[0];

function changed(patch: Record<string, unknown>): Record<string, unknown> {
  return { ...structuredClone(VALID), ...patch };
}

function withLegend(symbol: string, entry: StaticBoardDrawing['legend'][string]) {
  return { ...SILESIA_BOARD, legend: { ...SILESIA_BOARD.legend, [symbol]: entry } };
}

const SURFACES = [
  'camping',
  'silesia',
  'silesia-north',
  'silesia-west',
  'silesia-east',
  'silesia-south',
  'aurora',
];

const EARTH_DELVE = { dimension: EDimension.EARTH };

describe('delve profiles (REQ-DELVE-001)', () => {
  it('REQ-DELVE-001 the shipped profiles and entrances are valid and part of validateContent', () => {
    expect(delveContentFailures()).toEqual([]);
    expect(() => validateContent()).not.toThrow();
  });

  it.each([
    ['silesia-cave-north', 1, 110, [25, 95], [0, 1]],
    ['silesia-cave-west', 2, 130, [45, 115], [1, 2]],
    ['silesia-cave-south', 3, 160, [60, 150], [2, 3]],
  ])(
    'REQ-DELVE-001 %s is tier %i with the decided numbers',
    (id, tier, capacity, target, caves) => {
      const profile = delveProfileOf(id);
      expect(profile.tier).toBe(tier);
      expect(profile.recommendedCapacity).toBe(capacity);
      expect(profile.willTarget).toEqual(target);
      expect(profile.caveLevels).toEqual(caves);
      expect(profile.boss.squad).toBe('bone-court');
    },
  );

  it('REQ-DELVE-001 the NOWHERE dimension is rejected', () => {
    expect(delveProfileProblems(changed({ dimension: EDimension.NOWHERE }))).not.toEqual([]);
  });

  it.each([
    ['a tier outside 1..4', { tier: 5 }],
    ['caveLevels upside down', { caveLevels: [2, 1] }],
    ['a fractional cave count', { caveLevels: [0, 1.5] }],
    ['no squads', { squads: [] }],
    ['a chance above one', { chestChance: '3/2' }],
    ['a chance over zero', { guardedChestChance: '1/0' }],
    ['a numeric chance', { chestChance: 0.5 }],
    ['no cooldown', { cooldownDays: 0 }],
    ['capacity 0', { recommendedCapacity: 0 }],
    ['capacity above the cap', { recommendedCapacity: MAX_DELVE_WILL + 1 }],
    ['a fractional capacity', { recommendedCapacity: 10.5 }],
    ['willTarget upside down', { willTarget: [160, 100] }],
    ['willTarget above the cap', { willTarget: [100, MAX_DELVE_WILL + 1] }],
    ['a missing field', { willTarget: undefined }],
    ['an unknown field', { mood: 'grim' }],
  ])('REQ-DELVE-001 rejects %s', (_label, patch) => {
    expect(DelveProfileSchema.safeParse(changed(patch)).success).toBe(false);
  });

  it('REQ-DELVE-001 accepts the edges 1 and 500 of the Will numbers', () => {
    const edge = changed({ recommendedCapacity: MAX_DELVE_WILL, willTarget: [1, MAX_DELVE_WILL] });
    expect(MAX_DELVE_WILL).toBe(500);
    expect(DelveProfileSchema.safeParse(edge).success).toBe(true);
    expect(DelveProfileSchema.safeParse(changed({ recommendedCapacity: 1 })).success).toBe(true);
  });

  it.each([
    ['in the pool', 'lone-skeleton', ['skeleton-pack', 'bone-court']],
    ['as the boss', 'bone-court', ['lone-skeleton', 'skeleton-pack']],
  ])(
    'REQ-DELVE-001 a squad of a foreign dimension %s is rejected unless allowForeign lists it',
    (_label, squad, allowed) => {
      const all = changed({ ...EARTH_DELVE, allowForeign: [...allowed, squad] });
      expect(delveProfileProblems(all)).toEqual([
        'recipe "delve-small-cave" belongs to underworld, not to earth',
        'recipe "delve-cave" belongs to underworld, not to earth',
        'recipe "cave-boss" belongs to underworld, not to earth',
      ]);
      expect(delveProfileProblems(changed({ ...EARTH_DELVE, allowForeign: allowed }))).toEqual([
        `squad "${squad}" belongs to underworld, not to earth`,
        ...delveProfileProblems(all),
      ]);
    },
  );

  it.each([
    ['squad', { squads: [{ ...VALID.squads[0], squad: 'chest' }] }, '"chest" is not a squad'],
    ['boss', { boss: { squad: 'chest' } }, '"chest" is not a squad'],
    ['allowForeign', { allowForeign: ['chest'] }, '"chest" in allowForeign is not a squad'],
    ['recipe', { caveRecipe: 'no-such-cave' }, 'unknown recipe "no-such-cave"'],
  ])('REQ-DELVE-001 a wrong %s reference is reported', (_label, patch, problem) => {
    expect(delveProfileProblems(changed(patch))).toEqual([problem]);
  });

  it('REQ-DELVE-001 an unknown squad key is rejected by the schema', () => {
    expect(
      delveProfileProblems(changed({ squads: [{ ...VALID.squads[0], squad: 'ghost-army' }] })),
    ).not.toEqual([]);
  });

  it('REQ-DELVE-001 reports a profile listed twice', () => {
    expect(delveContentFailures([...DELVE_PROFILES, VALID], [])).toEqual([
      `[delve ${VALID.id}] listed twice`,
    ]);
  });

  it.each([
    ['no profile', { hexobjectKey: 'cave-entrance' }, '"cave-entrance" has no delveProfileId'],
    [
      'an unknown profile',
      { hexobjectKey: 'cave-entrance', overrides: { delveProfileId: 'nope' } },
      'unknown delve profile "nope"',
    ],
    [
      'a profile on an object that is no entrance',
      { hexobjectKey: 'camping-entrance', overrides: { delveProfileId: VALID.id } },
      '"camping-entrance" is not a delve entrance',
    ],
  ] as const)('REQ-DELVE-001 a drawn entrance with %s is reported', (_label, entry, problem) => {
    expect(delveEntranceProblems(withLegend('V', entry))).toEqual([problem]);
  });

  it('REQ-DELVE-001 an unknown profile id throws', () => {
    expect(() => delveProfileOf('nope')).toThrow('unknown delve profile "nope"');
  });

  it('REQ-DELVE-001 only the cave location holds delves', () => {
    expect(SURFACE_LOCATION_KEYS).toEqual(SURFACES);
    expect(isSurfaceLocation(DELVE_LOCATION)).toBe(false);
  });
});

describe('the boundary of a delve profile', () => {
  it('REQ-DB-001 REQ-DB-002 each shipped profile has five boulders, and a profile without them is valid', () => {
    for (const { boundary } of DELVE_PROFILES)
      expect(boundary).toEqual({ hexobjectKey: 'boulder', instances: 5 });
    expect(delveProfileProblems(changed({ boundary: undefined }))).toEqual([]);
  });

  it.each([
    ['an unknown kind', { hexobjectKey: 'no-such-token', instances: 5 }],
    ['zero tokens', { hexobjectKey: 'boulder', instances: 0 }],
    ['a fraction', { hexobjectKey: 'boulder', instances: 1.5 }],
    ['more than the stack holds', { hexobjectKey: 'boulder', instances: 6 }],
    ['two trees on one cell', { hexobjectKey: 'tree', instances: 2 }],
    ['an unknown field', { hexobjectKey: 'boulder', instances: 5, regrow: true }],
  ])('REQ-DB-003 a boundary with %s is refused', (_label, boundary) => {
    expect(DelveProfileSchema.safeParse(changed({ boundary })).success).toBe(false);
  });

  it.each([
    ['tree', 'boundary "tree" belongs to earth, not to underworld'],
    ['cave-exit', '"cave-exit" is not a resource'],
  ])('REQ-DB-003 a boundary of %s is reported', (hexobjectKey, problem) => {
    const boundary = { hexobjectKey, instances: 1 };
    expect(delveProfileProblems(changed({ boundary }))).toEqual([problem]);
  });

  it('REQ-DB-003 a boundary on a recipe without a doorway is reported', () => {
    expect(delveProfileProblems(changed({ entryRecipe: 'delve-entry' }))).toEqual([
      'recipe "delve-entry" for entry: a boundary needs a doorway',
    ]);
  });
});
