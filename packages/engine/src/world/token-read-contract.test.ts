import { describe, expect, expectTypeOf, it } from 'vitest';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { parseCoordinateKey } from '../utils/hex-utils';
import type { NewPairPlacement, NewTokenPlacement } from './croupier';
import { FREE, idsAt, put, silesia } from './drawn-token-test-setup';
import { croupierOf, GameBoards } from './game-boards';
import { visibleTokenAt } from './token-cells';
import {
  accessibleTokenOf,
  behaviorOn,
  boardCellsWithTokens,
  bottomTokenOn,
  concealedTokenOn,
  tokenAtHex,
  tokenOn,
  tokenOnBoard,
  tokensOnBoard,
  visibleTokensOn,
} from './token-commands';
import { flipToken } from './token-flip';
import type { TokenRegistry } from './token-registry';

type ReadToken = Readonly<THexobject>;
type PlacedOf<T> = Extract<T, { kind: 'PLACED' }>;

const AT = parseCoordinateKey(FREE);

function pileOfThree() {
  const world = silesia();
  put(world, FREE, 'boulder', 3);
  const { map } = world;
  const { tokens } = GameBoards.ofBoard(map);
  return { world, map, tokens, tile: map.tileAt(AT)!, ids: idsAt(world, FREE) };
}

describe('REQ-PM-009 REQ-PM-015 the types refuse a write to a token that was read', () => {
  it('REQ-PM-009 every read of a placed token gives read-only fields', () => {
    expectTypeOf<ReturnType<TokenRegistry['get']>>().toEqualTypeOf<ReadToken | null>();
    expectTypeOf<ReturnType<TokenRegistry['stackAt']>>().toEqualTypeOf<readonly ReadToken[]>();
    expectTypeOf<ReturnType<TokenRegistry['stacksOn']>>().toEqualTypeOf<
      ReadonlyMap<string, readonly ReadToken[]>
    >();
    expectTypeOf<ReturnType<GameBoards['tokenById']>>().toEqualTypeOf<ReadToken | null>();
    expectTypeOf<ReturnType<typeof visibleTokenAt>>().toEqualTypeOf<ReadToken | null>();
    expectTypeOf<ReturnType<ReturnType<typeof boardCellsWithTokens>['stackAt']>>().toEqualTypeOf<
      readonly ReadToken[]
    >();
    expectTypeOf<
      ReturnType<
        | typeof accessibleTokenOf
        | typeof behaviorOn
        | typeof bottomTokenOn
        | typeof concealedTokenOn
        | typeof tokenAtHex
        | typeof tokenOn
        | typeof tokenOnBoard
      >
    >().toEqualTypeOf<ReadToken | null>();
    expectTypeOf<ReturnType<typeof tokensOnBoard | typeof visibleTokensOn>>().toEqualTypeOf<
      ReadToken[]
    >();
  });

  it('REQ-PM-009 a new token comes back read-only from the croupier', () => {
    expectTypeOf<PlacedOf<NewTokenPlacement<THexobject>>['token']>().toEqualTypeOf<ReadToken>();
    expectTypeOf<PlacedOf<NewPairPlacement>['first']>().toEqualTypeOf<ReadToken>();
    expectTypeOf<PlacedOf<NewPairPlacement>['second']>().toEqualTypeOf<ReadToken>();
  });

  it('REQ-PM-009 a direct assignment does not compile', () => {
    const { map, tokens, tile, ids } = pileOfThree();
    const placed = croupierOf(map).placeNewToken(map, parseCoordinateKey('3:3'), (id) =>
      HexObjectFactory.create(id, 'boulder'),
    );
    if (placed.kind === 'REFUSED') throw new Error('the token was not placed');
    const refusedByTypes = [
      () => {
        // @ts-expect-error REQ-PM-009
        tokens.get(ids[0])!.concealed = true;
      },
      () => {
        // @ts-expect-error REQ-PM-009
        tokens.stackAt(map, AT)[0].quantity = 2;
      },
      () => {
        // @ts-expect-error REQ-PM-009
        tokenOn(map, tile)!.hexobjectKey = 'tree';
      },
      () => {
        // @ts-expect-error REQ-PM-009
        tokenOnBoard(map, ids[0])!.twoSided = { activeFace: 'BACK' };
      },
      () => {
        // @ts-expect-error REQ-PM-009
        placed.token.id = 'other';
      },
    ];

    expect(refusedByTypes).toHaveLength(5);
  });
});

describe('REQ-PM-010 REQ-PM-011 REQ-PM-012 the croupier still changes the same object', () => {
  it('REQ-PM-011 REQ-PM-016 each read gives the object that was placed, not a copy', () => {
    const { map, tokens } = pileOfThree();
    const created = HexObjectFactory.create('play:t4', 'boulder');
    const placed = croupierOf(map).placeNewToken(map, AT, () => created);

    expect(placed).toMatchObject({ kind: 'PLACED' });
    for (const read of [
      placed.kind === 'PLACED' && placed.token,
      tokens.get('play:t4'),
      tokens.get('play:t4'),
      tokens.stackAt(map, AT).at(-1),
      tokens.stacksOn(map).get(FREE)?.at(-1),
      tokenOnBoard(map, 'play:t4'),
    ])
      expect(read).toBe(created);
  });

  it('REQ-PM-010 REQ-PM-012 REQ-PM-013 a flip writes into the live object and keeps the order', () => {
    const { world, map, tokens, ids } = pileOfThree();
    const stack = tokens.stackAt(map, AT);
    const top = stack.at(-1)!;

    expect(flipToken(map, top.id, world.worldSeed)).toEqual({ kind: 'FLIPPED', face: 'BACK' });

    expect(top.twoSided?.activeFace).toBe('BACK');
    expect(tokens.stackAt(map, AT).map(({ id }) => id)).toEqual(ids);
    tokens.stackAt(map, AT).forEach((token, index) => expect(token).toBe(stack[index]));
  });

  it('REQ-PM-014 nested state is frozen at runtime, the token itself is not', () => {
    const { tokens, ids } = pileOfThree();
    const token = tokens.get(ids[2])!;

    expect(Object.isFrozen(token.twoSided)).toBe(true);
    expect(Object.isFrozen(token)).toBe(false);
    expect(() => (token.twoSided!.activeFace = 'BACK')).toThrow(TypeError);
  });
});
