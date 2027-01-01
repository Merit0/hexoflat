import { describe, expect, it, vi } from 'vitest';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import type * as BackPools from '../content/back-pools.content';
import type * as ContentMap from '../content/content-map';
import { CONTENT, type TContentCatalogue } from '../content/content-map';
import { backFaceFailures } from '../content/validate-two-sided';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { flip, outcomeIn, sidesOf, withStack } from './back-outcome-test-setup';
import { caveOf, EMPTY, shows } from './back-pool-test-setup';
import { FREE, idsAt, put, reload } from './drawn-token-test-setup';
import type * as EnabledTokenKinds from './enabled-token-kinds';
import { croupierOf } from './game-boards';
import { projectWorldSnapshot } from './client-projection';
import { tokenOnBoard } from './token-commands';

const NORTH = 'silesia-cave-north';
const SOUTH = 'silesia-cave-south';

vi.mock('../content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithPools } = await import('./back-pool-test-setup');
  return { ...original, CONTENT: contentWithPools(original.CONTENT) };
});
vi.mock('../content/back-pools.content', async (importOriginal) => {
  const { TEST_POOLS, caveOf: cave } = await import('./back-pool-test-setup');
  const caves = ['silesia-cave-north', 'silesia-cave-south'].map((id) => ({
    weight: 1,
    outcome: cave(id),
  }));
  return {
    ...(await importOriginal<typeof BackPools>()),
    BACK_POOLS: { ...TEST_POOLS, rubble: { entries: caves } },
  };
});
vi.mock('./enabled-token-kinds', async (importOriginal) => {
  const { kindsWithPools } = await import('./back-pool-test-setup');
  return kindsWithPools(await importOriginal<typeof EnabledTokenKinds>());
});

const BOULDER: THexobjectKey = 'boulder';
const profileOf = (sides: ReturnType<typeof sidesOf>) => sides?.back?.construction.delveProfileId;

function revealed(count: number) {
  const world = withStack(BOULDER, count);
  const ids = idsAt(world, FREE);
  flip(world, ids.at(-1)!);
  return { world, ids, top: ids.at(-1)! };
}

function bouldersOfBothProfiles() {
  const world = withStack(BOULDER);
  const found = new Map<string, THexobject['twoSided']>();
  while (found.size < 2) {
    const [id] = idsAt(world, FREE);
    flip(world, id);
    found.set(profileOf(sidesOf(world, id))!, sidesOf(world, id));
    croupierOf(world.map).removeToken(world.map, id);
    put(world, FREE, BOULDER);
  }
  return found;
}

describe('REQ-RT-021 the initial state of a pool outcome', () => {
  it('REQ-RT-021 the first flip writes the outcome and its state together', () => {
    const { world, top } = revealed(1);

    expect(sidesOf(world, top)).toMatchObject({
      activeFace: 'BACK',
      outcome: shows('cave-entrance'),
    });
    expect([NORTH, SOUTH]).toContain(profileOf(sidesOf(world, top)));
  });

  it('REQ-RT-023 one entrance with two profiles gives two different caves', () => {
    const found = bouldersOfBothProfiles();

    expect([...found.keys()].sort()).toEqual([NORTH, SOUTH]);
    expect(found.get(NORTH)?.outcome).toEqual(found.get(SOUTH)?.outcome);
  });

  it('REQ-RT-023 the state survives flips, loads and unrelated play', () => {
    const { world, ids, top } = revealed(3);
    const turned = structuredClone(sidesOf(world, top));
    flip(world, top);
    expect(sidesOf(world, top)).toEqual({ ...turned, activeFace: 'FRONT' });
    put(world, '5:8', BOULDER);
    flip(world, idsAt(world, '5:8')[0]);

    const loaded = reload(reload(world));
    flip(loaded, top);

    expect(sidesOf(loaded, top)).toEqual(turned);
    expect(sidesOf(loaded, ids[0])).toEqual({ activeFace: 'FRONT' });
  });

  it.each([NORTH, SOUTH, 'silesia-cave-west'])(
    'REQ-RT-023 a state that is written before the flip stays %s',
    (delveProfileId) => {
      const world = withStack(BOULDER);
      const [id] = idsAt(world, FREE);
      const back = { construction: { delveProfileId } };
      const token = tokenOnBoard(world.map, id)!;
      const twoSided = { activeFace: 'FRONT' as const, outcome: shows('cave-entrance'), back };
      croupierOf(world.map).changeTokenState(world.map, id, { ...token, twoSided });

      flip(world, id);

      expect(profileOf(sidesOf(world, id))).toBe(delveProfileId);
    },
  );

  it('REQ-RT-023 the state of one token is no part of the pool or of another token', () => {
    const { world, top } = revealed(1);
    const own = sidesOf(world, top)!.back!;
    const other = revealed(1);

    expect(own).toEqual(sidesOf(other.world, other.top)!.back);
    expect(own).not.toBe(sidesOf(other.world, other.top)!.back);
  });

  it('REQ-RT-021 the public outcome and the client view hold no profile', () => {
    const world = withStack(BOULDER);
    const [id] = idsAt(world, FREE);
    expect(outcomeIn(world, id)).toEqual(shows('cave-entrance'));
    flip(world, id);

    expect(JSON.stringify(projectWorldSnapshot(world, 'PLAYER', []))).not.toMatch(
      /silesia-cave|delveProfileId/,
    );
  });
});

describe('REQ-RT-022 the content check of an initial state', () => {
  const { boulder, coins } = CONTENT;
  const content = {
    boulder: { ...boulder, twoSided: { back: { type: 'POOL', poolId: 'stones' } } },
    coins,
    'cave-entrance': CONTENT['cave-entrance'],
  } as unknown as TContentCatalogue;
  const failuresOf = (outcome: unknown) =>
    backFaceFailures(content, new Set(), {
      stones: { entries: [{ weight: 1, outcome }] },
    } as BackPools.TBackPools);
  const cave = shows('cave-entrance');
  const state = { construction: { delveProfileId: NORTH } };

  const lifecycle = { consumeOn: 'SUCCESSFUL_RETURN' };

  it('REQ-RT-058 a cave can be declared for a single use', () => {
    expect(failuresOf({ ...caveOf(NORTH), lifecycle })).toEqual([]);
  });

  it('REQ-RT-022 a known cave, an item without a state and an empty back pass', () => {
    for (const outcome of [caveOf(NORTH), shows('coins'), EMPTY])
      expect(failuresOf(outcome)).toEqual([]);
  });

  it.each<[string, unknown, string]>([
    ['a cave without a state', cave, 'BACK_PROFILE_MISSING'],
    ['an unknown profile', caveOf('no-such-cave'), 'BACK_PROFILE_UNKNOWN'],
    ['a state of an item', { ...shows('coins'), initialState: state }, 'BACK_STATE_UNSUPPORTED'],
    ['a state of an empty back', { ...EMPTY, initialState: state }, 'BACK_POOL_INVALID'],
    ['a rule of an item', { ...shows('coins'), lifecycle }, 'BACK_LIFECYCLE_UNSUPPORTED'],
    ['a rule of an empty back', { ...EMPTY, lifecycle }, 'BACK_POOL_INVALID'],
    [
      'an unknown moment',
      { ...caveOf(NORTH), lifecycle: { consumeOn: 'DEATH' } },
      'BACK_POOL_INVALID',
    ],
    ['a state without a profile', { ...cave, initialState: {} }, 'BACK_POOL_INVALID'],
    [
      'an empty profile',
      { ...cave, initialState: { construction: { delveProfileId: '' } } },
      'BACK_POOL_INVALID',
    ],
    [
      'another field',
      { ...cave, initialState: { construction: { delveProfileId: NORTH, isLocked: true } } },
      'BACK_POOL_INVALID',
    ],
    ['an unknown kind', shows('test-nothing-like-this'), 'BACK_POOL_INVALID'],
  ])('REQ-RT-022 %s is refused', (_title, outcome, code) => {
    expect(failuresOf(outcome).map((failure) => failure.split(':')[0])).toContain(code);
  });

  it('REQ-RT-022 the failure names the pool and the entry', () => {
    expect(failuresOf(cave)).toEqual(['BACK_PROFILE_MISSING: [stones] entries.0']);
  });
});
