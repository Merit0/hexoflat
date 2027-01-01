import { afterEach, describe, expect, it, vi } from 'vitest';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import type * as ContentMap from '../content/content-map';
import type * as BackPools from '../content/back-pools.content';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { parseCoordinateKey } from '../utils/hex-utils';
import { activeBehaviorOf } from './active-behavior';
import { outcomeOf } from './back-outcome';
import { COIN_BOULDER, EMPTY, HOLLOW_BOULDER, shows } from './back-pool-test-setup';
import { projectWorldSnapshot } from './client-projection';
import { projectTokenEvents, visibleTokenSpots } from './client-token-events';
import {
  FREE,
  idAt,
  idsAt,
  opened,
  played,
  reload,
  savedWith,
  silesia,
  slots,
  tokenAt,
  TREE,
} from './drawn-token-test-setup';
import type * as EnabledTokenKinds from './enabled-token-kinds';
import { croupierOf, GameBoards } from './game-boards';
import { drawnAsBefore, drawBoulders } from './redraw-test-setup';
import { SaveDocumentInvalidError } from './save-document-error';
import { storedBoardOf } from './saved-board-test-setup';
import { clientWorldSnapshotSchema, shownKindOf, type ServerWorld } from './server-world';
import { behaviorOn, tokenOnBoard } from './token-commands';
import { TokenStateRefusedError } from './token-mutation';
import { savedTokenOf, savedTokenSchema } from './token-state';
import { hydrateToken } from './hydrate-token';
import { TWO_WAY_GATE } from './two-sided-test-setup';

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
const stored = (value: unknown): unknown => JSON.parse(JSON.stringify(value));
describe('REQ-TS-042 the stored outcome', () => {
  const cave = { construction: { delveProfileId: 'silesia-cave-north' } };

  it.each<[string, string, object]>([
    ['a back without an outcome', 'boulder', { activeFace: 'BACK' }],
    ['no outcome value', 'boulder', { activeFace: 'BACK', outcome: null }],
    [
      'a kind without the type',
      'boulder',
      { activeFace: 'BACK', outcome: { hexobjectKey: 'coins' } },
    ],
    ['an unknown kind', 'boulder', { activeFace: 'BACK', outcome: shows('nobody') }],
    ['the token itself', 'boulder', { activeFace: 'BACK', outcome: shows('boulder') }],
    ['a two-sided kind', 'boulder', { activeFace: 'BACK', outcome: shows('tree') }],
    ['a kind without an action', 'boulder', { activeFace: 'BACK', outcome: shows('fireplace') }],
    [
      'an empty outcome with a kind',
      'boulder',
      { activeFace: 'BACK', outcome: { ...EMPTY, x: 1 } },
    ],
    ['an outcome of a fixed back', TWO_WAY_GATE, { activeFace: 'BACK', outcome: EMPTY }],
    ['an outcome of a one-sided kind', 'cave-entrance', { activeFace: 'FRONT', outcome: EMPTY }],
    ['a state of an empty back', 'boulder', { activeFace: 'BACK', outcome: EMPTY, back: cave }],
    ['a state of an item', 'boulder', { activeFace: 'BACK', outcome: shows('coins'), back: cave }],
    ['a state without an outcome', 'tree', { activeFace: 'FRONT', back: cave }],
  ])('REQ-TS-042 %s is refused at the change, at the entry and at the load', (_, kind, sides) => {
    const world = withStack(kind as THexobjectKey);
    const { map } = world;
    const next = { ...token(kind, FIRST), twoSided: sides } as THexobject;
    const before = stateOf(world);

    expect(() => croupierOf(map).changeTokenState(map, FIRST, next)).toThrow(
      TokenStateRefusedError,
    );
    expect(
      croupierOf(map).placeToken(map, parseCoordinateKey('5:8'), { ...next, id: 'new' }),
    ).toMatchObject({ kind: 'REFUSED' });
    expect(savedTokenSchema.safeParse(stored(next)).success).toBe(false);
    expect(stateOf(world)).toEqual(before);
  });

  it('REQ-TS-040 an assigned outcome is never replaced or cleared', () => {
    const world = withStack(BOULDER);
    const { map } = world;
    writeOutcome(world, FIRST, EMPTY);
    const held = tokenOnBoard(map, FIRST)!;

    for (const twoSided of [
      { activeFace: 'FRONT' as const },
      { activeFace: 'BACK' as const, outcome: shows('coins') },
    ])
      expect(() => croupierOf(map).changeTokenState(map, FIRST, { ...held, twoSided })).toThrow(
        /twoSided\.outcome/,
      );
    expect(sidesOf(world, FIRST)).toEqual({ activeFace: 'FRONT', outcome: EMPTY });
  });

  it('REQ-TS-042 the save names the outcome and holds no definition or pool', () => {
    const world = withStack(COIN_BOULDER);
    flip(world, FIRST);

    const saved = stored(savedTokenOf(tokenOnBoard(world.map, FIRST)!)) as Record<string, unknown>;

    expect(saved.twoSided).toEqual({ activeFace: 'BACK', outcome: shows('coins') });
    expect(JSON.stringify(saved)).not.toMatch(/weight|entries|coins-only|spritePath/);
    expect(hydrateToken(savedTokenSchema.parse(saved))).toEqual(tokenOnBoard(world.map, FIRST));
  });

  it('REQ-TS-040 REQ-TS-042 a kept outcome that left the pool still loads', () => {
    const world = withStack(HOLLOW_BOULDER);
    writeOutcome(world, FIRST, shows('sword'), 'BACK');

    const back = reload(world);

    expect(sidesOf(back, FIRST)).toEqual({ activeFace: 'BACK', outcome: shows('sword') });
  });
});

describe('REQ-TS-050 the outcome over saves', () => {
  it('REQ-TS-040 a drawn boulder goes back, front, save, back with one outcome', () => {
    drawBoulders(5);
    const world = silesia();
    const [top] = slots(4);
    const outcome = outcomeIn(world, top);
    flip(world, top);
    const turned = sidesOf(world, top);
    expect(turned).toMatchObject({ activeFace: 'BACK', outcome });
    flip(world, top);
    const front = { ...turned, activeFace: 'FRONT' };

    const loaded = reload(reload(world));

    expect(sidesOf(loaded, top)).toEqual(front);
    expect(storedBoardOf(loaded).drawnChanges).toEqual([
      {
        change: 'CHANGED',
        id: top,
        hexobjectKey: 'boulder',
        state: { twoSided: front },
      },
    ]);
    flip(loaded, top);
    expect(sidesOf(reload(loaded), top)).toEqual(turned);
  });

  it('REQ-TS-037 an assigned empty back survives loads and is not drawn again', () => {
    const world = withStack(BOULDER);
    writeOutcome(world, FIRST, EMPTY, 'BACK');

    const loaded = reload(reload(world));

    expect(sidesOf(loaded, FIRST)).toEqual({ activeFace: 'BACK', outcome: EMPTY });
    expect(outcomeOf(tokenOnBoard(loaded.map, FIRST)!, 'another-seed')).toEqual(EMPTY);
  });

  it('REQ-TS-050 an untouched stack leaves no record and keeps its outcomes', () => {
    drawBoulders(5);
    const world = silesia();
    const boulders = slots(0, 1, 2, 3, 4);

    const loaded = reload(world);

    expect(storedBoardOf(loaded).drawnChanges).toEqual([]);
    expect(outcomesIn(loaded, boulders)).toEqual(outcomesIn(world, boulders));
  });

  it('REQ-TS-042 a drawn token with a wrong outcome is a damaged save', () => {
    const tree = { change: 'CHANGED', id: idAt(TREE), hexobjectKey: 'tree' };
    const saved = (twoSided: object) => savedWith({ ...tree, state: { twoSided } });

    const good = { activeFace: 'BACK', outcome: shows('cave-entrance') };
    const lifecycle = { consumeOn: 'SUCCESSFUL_RETURN' };
    for (const kept of [good, { ...good, lifecycle }])
      expect(tokenAt(opened(saved(kept)), TREE)?.twoSided).toEqual(kept);
    for (const wrong of [
      { activeFace: 'BACK' },
      { ...good, outcome: shows('tree') },
      { activeFace: 'FRONT', lifecycle },
      { ...good, lifecycle: { consumeOn: 'DEATH' } },
    ])
      expect(() => opened(saved(wrong))).toThrow(SaveDocumentInvalidError);
  });
});

describe('REQ-TS-037 an empty back', () => {
  it('REQ-TS-037 it has no behavior and no action, and the boulder stays', () => {
    const world = withStack(HOLLOW_BOULDER, 2);
    const [, top] = played(1, 2);
    flip(world, top);

    expect(activeBehaviorOf(tokenOnBoard(world.map, top)!)).toBeNull();
    expect(behaviorOn(world.map, { coordinates: parseCoordinateKey(FREE) })).toBeNull();
    expect(idsAt(world, FREE)).toEqual(played(1, 2));
    const { tokens } = clientWorldSnapshotSchema.parse(
      stored(projectWorldSnapshot(world, 'PLAYER', [])),
    );
    expect(tokens.find(({ id }) => id === top)).toEqual({
      id: top,
      kind: HOLLOW_BOULDER,
      coordinates: parseCoordinateKey(FREE),
      face: 'BACK',
      activeKind: null,
      options: [],
    });
    expect(shownKindOf({ kind: HOLLOW_BOULDER, activeKind: null })).toBe(HOLLOW_BOULDER);
  });
});

describe('REQ-TS-045 the client never learns a hidden outcome', () => {
  const sent = (world: ServerWorld) => JSON.stringify(projectWorldSnapshot(world, 'PLAYER', []));

  it('REQ-TS-045 a front sends the same bytes with any outcome and without one', () => {
    const views = [null, EMPTY, shows('coins'), shows('cave-entrance')].map((outcome) => {
      const world = withStack(BOULDER);
      if (outcome) writeOutcome(world, FIRST, outcome);
      return sent(world);
    });

    expect(new Set(views).size).toBe(1);
    expect(views[0]).not.toMatch(/outcome|activeKind|twoSided/);
  });

  it('REQ-TS-045 a token that turned back to its front hides its outcome again', () => {
    const world = withStack(COIN_BOULDER);
    const before = sent(world);
    flip(world, FIRST);
    expect(sent(world)).toContain('"activeKind":"coins"');

    flip(world, FIRST);

    expect(sent(world)).toBe(before);
  });

  it('REQ-TS-045 the event of a flip names no outcome', () => {
    const world = withStack(COIN_BOULDER);
    const { map } = world;
    const { tokenEvents } = GameBoards.ofBoard(map);
    const spots = new Map([[map.id, visibleTokenSpots(map, 'FOGGED')]]);
    tokenEvents.drain();
    flip(world, FIRST);

    const events = projectTokenEvents(tokenEvents.drain(), spots, spots);

    expect(events).toEqual([
      {
        type: 'TOKEN_STATE_CHANGED',
        payload: { boardId: map.id, tokenId: FIRST, at: parseCoordinateKey(FREE) },
      },
    ]);
  });

  it('REQ-TS-045 the snapshot never carries the seed of the draw', () => {
    const world = { ...withStack(BOULDER), worldSeed: 'the-private-seed' };
    expect(sent(world)).not.toContain('the-private-seed');
  });
});
