import { afterEach, describe, expect, it, vi } from 'vitest';
import { backFaceFailures } from '../content/validate-two-sided';
import { CONTENT, type TContentCatalogue } from '../content/content-map';
import type * as ContentMap from '../content/content-map';
import type * as BackPools from '../content/back-pools.content';
import {
  backPoolSchema,
  ContentDefinitionSchema,
  MAX_POOL_WEIGHT,
} from '../content/content-schema';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { parseCoordinateKey } from '../utils/hex-utils';
import { activeBehaviorOf } from './active-behavior';
import { drawOutcome, outcomeOf } from './back-outcome';
import { COIN_BOULDER, EMPTY, HOLLOW_BOULDER, shows, TEST_POOLS } from './back-pool-test-setup';
import { FREE, idAt, idsAt, played, put, silesia, slots, TREE } from './drawn-token-test-setup';
import type * as EnabledTokenKinds from './enabled-token-kinds';
import { croupierOf } from './game-boards';
import { drawnAsBefore, drawBoulders } from './redraw-test-setup';
import { tokenOnBoard } from './token-commands';
import { flipToken } from './token-flip';
import { CAIRN, EGG, TWO_WAY_GATE } from './two-sided-test-setup';

import {
  token,
  flip,
  sidesOf,
  outcomeIn,
  outcomesIn,
  withStack,
  stateOf,
  writeOutcome,
} from './back-outcome-test-setup';

vi.mock('../content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithPools } = await import('./back-pool-test-setup');
  return { ...original, CONTENT: contentWithPools(original.CONTENT) };
});
vi.mock('../content/back-pools.content', async (importOriginal) => {
  const { TEST_POOLS: pools } = await import('./back-pool-test-setup');
  return { ...(await importOriginal<typeof BackPools>()), BACK_POOLS: pools };
});
vi.mock('./enabled-token-kinds', async (importOriginal) => {
  const { kindsWithPools } = await import('./back-pool-test-setup');
  return kindsWithPools(await importOriginal<typeof EnabledTokenKinds>());
});
vi.mock('../registry/location-key', async (importOriginal) => {
  const { withRedrawnSilesia } = await import('./redrawn-location-test-setup');
  return withRedrawnSilesia(importOriginal);
});

afterEach(drawnAsBefore);

const BOULDER = 'boulder' as THexobjectKey;
const [FIRST] = played(1);
const LAST_POINT = 1 - 2 ** -52;
const [FLIPPED_BACK, FLIPPED_FRONT] = ['BACK', 'FRONT'].map((face) => ({ kind: 'FLIPPED', face }));

describe('REQ-TS-044 the draw from a pool', () => {
  const pool = {
    entries: [
      { weight: 2, outcome: shows('coins') },
      { weight: 1, outcome: EMPTY },
      { weight: 1, outcome: shows('sword') },
    ],
  };

  it.each([
    [0, 0],
    [0.5 - 2 ** -52, 0],
    [0.5, 1],
    [0.75 - 2 ** -52, 1],
    [0.75, 2],
    [LAST_POINT, 2],
  ])('REQ-TS-044 the point %d gives entry %d', (point, index) => {
    expect(drawOutcome(pool, () => point)).toEqual(pool.entries[index].outcome);
  });

  it('REQ-TS-044 the smallest entry of the heaviest pool is reachable at both ends', () => {
    const light = { weight: 1, outcome: EMPTY };
    const heavy = { weight: MAX_POOL_WEIGHT - 1, outcome: shows('coins') };
    expect(backPoolSchema.safeParse({ entries: [light, heavy] }).success).toBe(true);

    expect(drawOutcome({ entries: [light, heavy] }, () => 0)).toEqual(EMPTY);
    expect(drawOutcome({ entries: [light, heavy] }, () => 1 / MAX_POOL_WEIGHT)).toEqual(
      heavy.outcome,
    );
    expect(drawOutcome({ entries: [heavy, light] }, () => LAST_POINT)).toEqual(EMPTY);
  });

  it.each([
    [COIN_BOULDER, shows('coins')],
    [HOLLOW_BOULDER, EMPTY],
  ])('REQ-TS-044 a pool of one entry gives it to every %s', (kind, outcome) => {
    for (const id of played(1, 2, 3)) expect(outcomeOf(token(kind, id), 'seed')).toEqual(outcome);
  });
});

describe('REQ-TS-035 REQ-TS-043 the content of a pool', () => {
  const { boulder, coins } = CONTENT;
  const pools = (raw: unknown) => ({ stones: raw }) as BackPools.TBackPools;
  const front = { ...boulder, twoSided: { back: { type: 'POOL', poolId: 'stones' } } };
  const codesOf = (
    raw: unknown,
    kinds: object = { boulder: front, coins },
    enabled: string[] = [],
  ) =>
    backFaceFailures(kinds as TContentCatalogue, new Set(enabled), pools(raw)).map(
      (failure) => failure.split(':')[0],
    );
  const one = (weight: unknown, outcome: unknown = shows('coins')) => ({
    entries: [{ weight, outcome }],
  });

  it('REQ-TS-035 REQ-TS-052 the test pools pass, two of them shared and one for no resource', () => {
    expect(backFaceFailures()).toEqual([]);
    const poolOf = (kind: THexobjectKey) => CONTENT[kind].twoSided?.back;
    expect(poolOf(EGG)).toEqual(poolOf(CAIRN));
    expect([CONTENT[EGG].groupType, CONTENT[CAIRN].groupType]).toEqual(['loot', 'resource']);
  });

  it('REQ-TS-053 REQ-RT-027 REQ-RT-028 shipped content has the pools of the tree and the boulder', async () => {
    const shipped = await vi.importActual<typeof BackPools>('../content/back-pools.content');
    expect(Object.keys(shipped.BACK_POOLS)).toEqual(['tree', 'boulder']);
  });

  it('REQ-TS-035 a kind names one back or one pool', () => {
    const declares = (back: unknown) =>
      ContentDefinitionSchema.safeParse({ ...boulder, twoSided: { back } }).success;
    expect(declares({ type: 'POOL', poolId: 'stones' })).toBe(true);
    for (const back of [
      { type: 'POOL' },
      { type: 'POOL', poolId: '' },
      { type: 'POOL', poolId: 'stones', hexobjectKey: 'coins' },
      { type: 'EMPTY' },
      { type: 'AMBUSH' },
    ])
      expect(declares(back)).toBe(false);
  });

  it('REQ-TS-043 an unknown pool is refused', () => {
    expect(
      backFaceFailures({ boulder: front } as unknown as TContentCatalogue, new Set(), {}),
    ).toEqual(['BACK_UNKNOWN_POOL: [boulder] names no pool "stones"']);
  });

  it.each([
    ['no entries', { entries: [] }],
    ['no list', {}],
    ['a zero weight', one(0)],
    ['a negative weight', one(-1)],
    ['a part of a weight', one(0.5)],
    ['an endless weight', one(Infinity)],
    ['no number', one(NaN)],
    ['a text weight', one('5')],
    ['a total above the limit', { entries: [one(MAX_POOL_WEIGHT).entries[0], one(1).entries[0]] }],
    ['an unknown kind', one(1, shows('test-nothing-like-this'))],
    ['an unknown outcome', one(1, { type: 'AMBUSH' })],
    ['a pool in a pool', one(1, { type: 'POOL', poolId: 'stones' })],
    ['an empty outcome with a kind', one(1, { ...EMPTY, hexobjectKey: 'coins' })],
    ['an extra field', { ...one(1), depth: 2 }],
  ])('REQ-TS-043 %s is refused', (_, raw) => {
    expect(codesOf(raw)).toContain('BACK_POOL_INVALID');
    expect(codesOf(raw, {})).toContain('BACK_POOL_INVALID');
  });

  it('REQ-TS-043 each kind of the pool obeys the rules of a fixed back', () => {
    const entries = [one(1).entries[0], one(1, shows('boulder')).entries[0]];
    expect(codesOf({ entries })).toEqual(['BACK_IS_ITSELF']);
    const ring = { boulder: front, coins: { ...coins, twoSided: front.twoSided } };
    expect(codesOf(one(1), ring)).toEqual(['BACK_IS_TWO_SIDED', 'BACK_IS_ITSELF']);
    expect(codesOf(one(1), { boulder: front })).toEqual(['BACK_UNKNOWN_KIND']);
    expect(codesOf(one(1), undefined, ['boulder'])).toEqual(['BACK_DISABLED']);
    expect(codesOf(one(1), undefined, ['boulder', 'coins'])).toEqual([]);
    expect(codesOf(one(1), { boulder: { ...front, collision: 'none' }, coins })).toEqual([
      'BACK_BLOCKS_OPEN_FRONT',
    ]);
    expect(codesOf(one(1), { boulder: front, coins: { ...coins, actions: undefined } })).toEqual([
      'BACK_HAS_NO_ACTION',
    ]);
  });

  it('REQ-TS-052 a new item in a pool needs only content', () => {
    const entries = [
      ...TEST_POOLS.trinkets.entries,
      { weight: 1, outcome: shows('health-bottle') },
    ];
    const wider = { ...TEST_POOLS, trinkets: { entries } };
    expect(backFaceFailures(CONTENT, new Set(), wider)).toEqual([]);

    const held = token(CAIRN);
    const twoSided = {
      activeFace: 'BACK' as const,
      outcome: drawOutcome(wider.trinkets, () => LAST_POINT),
    };
    expect(activeBehaviorOf({ ...held, twoSided })).toEqual(token('health-bottle'));
  });
});

describe('REQ-TS-038 REQ-TS-039 each physical token has its own outcome', () => {
  it('REQ-TS-038 five drawn boulders of one cell keep five independent outcomes', () => {
    drawBoulders(5);
    const world = silesia();
    const boulders = slots(0, 1, 2, 3, 4);
    const outcomes = outcomesIn(world, boulders);
    expect(idsAt(world, FREE)).toEqual(boulders);
    expect(new Set(outcomes.map((outcome) => JSON.stringify(outcome))).size).toBeGreaterThan(1);
    expect(boulders.map((id) => sidesOf(world, id))).toEqual(
      boulders.map(() => ({ activeFace: 'FRONT' })),
    );

    for (const depth of [4, 3, 2, 1, 0]) {
      const top = boulders[depth];
      expect(flip(world, top)).toEqual(FLIPPED_BACK);
      expect(sidesOf(world, top)).toMatchObject({
        activeFace: 'BACK',
        outcome: outcomes[depth],
      });
      croupierOf(world.map).removeToken(world.map, top);
      expect(outcomesIn(world, boulders.slice(0, depth))).toEqual(outcomes.slice(0, depth));
    }
  });

  it('REQ-TS-039 unrelated play, the cell and the depth do not change an outcome', () => {
    const calm = withStack(BOULDER, 3);
    const busy = withStack(BOULDER, 3);
    const boulders = played(1, 2, 3);
    flip(busy, idAt(TREE));
    put(busy, '5:8', HOLLOW_BOULDER, 2);
    flip(busy, 'play:t5');
    croupierOf(busy.map).moveToken(busy.map, boulders[0], parseCoordinateKey('5:9'));

    expect(outcomesIn(busy, boulders)).toEqual(outcomesIn(calm, boulders));
  });

  it('REQ-TS-039 the outcome needs the secret of the world, not the id alone', () => {
    const ids = Array.from({ length: 40 }, (_, index) => `play:t${index + 1}`);
    const drawnWith = (seed: string) => ids.map((id) => outcomeOf(token('boulder', id), seed));

    expect(drawnWith('seed-a')).toEqual(drawnWith('seed-a'));
    expect(drawnWith('seed-a')).not.toEqual(drawnWith('seed-b'));
  });

  it('REQ-TS-040 a new boulder on the same cell takes no stored outcome', () => {
    const world = withStack(BOULDER);
    flip(world, FIRST);
    croupierOf(world.map).removeToken(world.map, FIRST);

    put(world, FREE, BOULDER);

    expect(idsAt(world, FREE)).toEqual(['play:t2']);
    expect(sidesOf(world, 'play:t2')).toEqual({ activeFace: 'FRONT' });
  });

  it('REQ-TS-049 two tokens of one kind share no state', () => {
    const world = withStack(BOULDER, 2);
    const [lower, top] = played(1, 2);
    writeOutcome(world, lower, shows('sword'));

    flip(world, top);

    expect(sidesOf(world, lower)).toEqual({ activeFace: 'FRONT', outcome: shows('sword') });
  });
});

describe('REQ-TS-040 REQ-TS-041 the outcome and the flip are one change', () => {
  it('REQ-TS-040 REQ-TS-051 a query gives the outcome of the later flip and changes nothing', () => {
    const world = withStack(BOULDER);
    const before = stateOf(world);
    const seen = [outcomeIn(world, FIRST), outcomeIn(world, FIRST)];
    expect(stateOf(world)).toEqual(before);

    flip(world, FIRST);

    expect(seen).toEqual([sidesOf(world, FIRST)?.outcome, sidesOf(world, FIRST)?.outcome]);
    const events = stateOf(world).events.slice(before.events.length);
    expect(events).toMatchObject([
      { type: 'TOKEN_STATE_CHANGED', payload: { tokenId: FIRST, changed: ['twoSided'] } },
    ]);
  });

  it('REQ-TS-040 later flips keep the outcome, also against the draw of today', () => {
    const world = withStack(BOULDER);
    const other = [shows('coins'), EMPTY].find(
      (outcome) => JSON.stringify(outcome) !== JSON.stringify(outcomeIn(world, FIRST)),
    )!;
    writeOutcome(world, FIRST, other);

    for (const [face, result] of [
      ['BACK', FLIPPED_BACK],
      ['FRONT', FLIPPED_FRONT],
      ['BACK', FLIPPED_BACK],
    ]) {
      expect(flip(world, FIRST)).toEqual(result);
      expect(sidesOf(world, FIRST)).toEqual({ activeFace: face, outcome: other });
    }
  });

  it('REQ-TS-041 a refused flip assigns nothing and names no outcome', () => {
    const world = withStack(BOULDER, 2);
    const [lower, top] = played(1, 2);
    const { map, worldSeed } = world;
    croupierOf(map).placeToken(map, parseCoordinateKey('5:8'), {
      ...token('boulder', 'secret'),
      concealed: true,
    });
    const before = stateOf(world);

    expect(flip(world, lower)).toEqual({ kind: 'REFUSED', code: 'TOKEN_COVERED' });
    expect(flipToken(map, 'nobody', worldSeed)).toEqual({ kind: 'REFUSED', code: 'HIDDEN' });
    expect(flipToken(map, 'secret', worldSeed)).toEqual({ kind: 'REFUSED', code: 'HIDDEN' });
    expect(flipToken(map, top)).toEqual({ kind: 'REFUSED', code: 'OUTCOME_SEED_REQUIRED' });
    expect(stateOf(world)).toEqual(before);
  });

  it('REQ-TS-036 a fixed back needs no seed and stores no outcome', () => {
    const world = withStack(TWO_WAY_GATE);

    expect(flipToken(world.map, FIRST)).toEqual(FLIPPED_BACK);

    expect(sidesOf(world, FIRST)).toEqual({ activeFace: 'BACK' });
    expect(outcomeIn(world, FIRST)).toEqual(shows('cave-entrance'));
    expect(activeBehaviorOf(tokenOnBoard(world.map, FIRST)!)?.hexobjectKey).toBe('cave-entrance');
  });

  it('REQ-TS-053 a one-sided token has no outcome', () => {
    expect(outcomeOf(token('chest'), 'seed')).toBeNull();
    expect(token('chest')).not.toHaveProperty('twoSided');
  });
});

it('REQ-TS-052 a token that is no resource plays from the shared pool', () => {
  const world = withStack(EGG);
  writeOutcome(world, FIRST, shows('coins'));
  flip(world, FIRST);
  expect(activeBehaviorOf(tokenOnBoard(world.map, FIRST)!)).toEqual(token('coins', FIRST));
});
