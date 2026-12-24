import { exploreCells } from './exploration-test-setup';
import { describe, expect, it } from 'vitest';
import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import HexMapModel from '../map/models/hex-map-model';
import { BoardHeldError, BoardNotLoadedError, TokenRegistry } from './token-registry';
import { TokenMissingError } from './croupier';
import { projectTokenEvents, visibleTokenSpots } from './client-token-events';
import { ALL_TOKEN_KINDS, testBoard, testCell, testGame } from './game-boards-test-setup';
import { concealedTokenOn, tokenOn } from './token-commands';
import { croupierOf } from './game-boards';

const A = { columnIndex: 1, rowIndex: 1 };
const B = { columnIndex: 2, rowIndex: 1 };
const CELL_TAKEN = { kind: 'REFUSED', code: 'TOKEN_CELL_TAKEN' };

function board(kinds: ReadonlySet<EHexobjectGroup> = ALL_TOKEN_KINDS) {
  const game = testGame(kinds);
  const [a, b] = [testCell(A), testCell(B)];
  const map = testBoard({ id: 'b', cells: [a, b] }, game);
  game.load({ map });
  return { game, map, a, b };
}

const tree = (id = 'b:1:1') => HexObjectFactory.create(id, HEXOBJECT_KEYS.TREE);
const concealed = (id: string): THexobject => ({ ...tree(id), concealed: true });

function stackIds({ game, map }: ReturnType<typeof board>, at: IHexCoordinates) {
  return game.tokens.stackAt(map, at).map(({ id }) => id);
}

function stateOf(setup: ReturnType<typeof board>) {
  return {
    ids: setup.game.tokens.ids(),
    a: stackIds(setup, A),
    b: stackIds(setup, B),
    events: setup.game.tokenEvents.size,
    serial: setup.game.croupier.nextTokenSerial,
  };
}

function codeOf(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof TokenMissingError ? error.code : String(error);
  }
}

describe('REQ-CMD-04 token notices use the visible endpoints of a command', () => {
  it('REQ-CMD-04 suppresses moves into or out of fog and keeps moves between visible hexes', () => {
    const { game, map, a, b } = board();
    exploreCells(map, a.coordinates);
    croupierOf(map).placeToken(map, a.coordinates, tree());
    game.tokenEvents.drain();
    const visible = () => new Map([['b', visibleTokenSpots(map, 'FOGGED')]]);
    const move = (to: HexTileModel) => {
      const before = visible();
      croupierOf(map).moveToken(map, 'b:1:1', to.coordinates);
      return projectTokenEvents(game.tokenEvents.drain(), before, visible());
    };

    expect(move(b)).toEqual([]);
    expect(move(a)).toEqual([]);
    exploreCells(map, b.coordinates);
    expect(move(b).map(({ type }) => type)).toEqual(['TOKEN_MOVED']);
  });

  it('REQ-CMD-04 a concealed token is not visible on a revealed hex', () => {
    const { map, a } = board();
    exploreCells(map, a.coordinates);

    croupierOf(map).placeToken(map, a.coordinates, concealed('b:t1'));

    expect(visibleTokenSpots(map, 'FOGGED')).toEqual(new Map());
    expect(visibleTokenSpots(map, 'UNFOGGED')).toEqual(new Map());
  });

  it('REQ-CMD-04 a state change of a visible token leaves out the changed fields', () => {
    const { game, map, b } = board();
    const token = tree('b:2:1');
    exploreCells(map, b.coordinates);
    croupierOf(map).placeToken(map, b.coordinates, token);
    game.tokenEvents.drain();
    const visible = new Map([['b', visibleTokenSpots(map, 'FOGGED')]]);

    croupierOf(map).changeTokenState(map, { ...token, quantity: 2 });

    expect(projectTokenEvents(game.tokenEvents.drain(), visible, visible)).toEqual([
      {
        type: 'TOKEN_STATE_CHANGED',
        payload: { tokenId: 'b:2:1', boardId: 'b', at: B },
      },
    ]);
  });
});

describe('REQ-TOOL-48 only a token that lies on its cell occupies it', () => {
  it.each([
    ['on', 'on', CELL_TAKEN, 'first'],
    ['on', 'above', { kind: 'PLACED' }, 'first'],
    ['above', 'on', { kind: 'PLACED' }, 'second'],
    ['above', 'above', { kind: 'PLACED' }, undefined],
  ] as const)(
    'REQ-TOOL-48 one kind: the first %s, the second %s',
    (firstLevel, secondLevel, answer, occupant) => {
      const { game, map, a, b } = board();
      const croupier = croupierOf(map);
      croupier.placeToken(map, a.coordinates, tree('first'), firstLevel);

      expect(croupier.placeToken(map, a.coordinates, tree('second'), secondLevel)).toEqual(answer);
      expect(tokenOn(map, a)?.id).toBe(occupant);
      croupier.moveToken(map, 'first', b.coordinates);
      expect(game.tokens.placeOf('first')).toMatchObject({ at: B, level: firstLevel });
    },
  );
});

describe('REQ-CMD-01 each token command emits exactly one matching event', () => {
  it('REQ-CMD-01 placeToken by the croupier emits TOKEN_PLACED', () => {
    const { game, map, a } = board();
    const token = tree();

    expect(croupierOf(map).placeToken(map, a.coordinates, token)).toEqual({ kind: 'PLACED' });

    expect(tokenOn(map, a)).toBe(token);
    expect(game.tokenEvents.drain()).toEqual([
      {
        type: 'TOKEN_PLACED',
        payload: { tokenId: 'b:1:1', boardId: 'b', at: A },
      },
    ]);
  });

  it('REQ-CMD-01 moveToken emits TOKEN_MOVED with from and to', () => {
    const setup = board();
    const token = tree();
    croupierOf(setup.map).placeToken(setup.map, setup.a.coordinates, token);
    setup.game.tokenEvents.drain();

    expect(croupierOf(setup.map).moveToken(setup.map, token.id, setup.b.coordinates)).toEqual({
      kind: 'PLACED',
    });

    expect(tokenOn(setup.map, setup.b)).toBe(token);
    expect([stackIds(setup, A), stackIds(setup, B)]).toEqual([[], ['b:1:1']]);
    expect(setup.game.tokenEvents.drain()).toEqual([
      {
        type: 'TOKEN_MOVED',
        payload: { tokenId: 'b:1:1', boardId: 'b', from: A, to: B },
      },
    ]);
  });

  it('REQ-CMD-01 removeToken by the croupier emits TOKEN_REMOVED', () => {
    const { game, map, a } = board();
    croupierOf(map).placeToken(map, a.coordinates, tree());
    game.tokenEvents.drain();

    expect(croupierOf(map).removeToken(map, 'b:1:1').id).toBe('b:1:1');

    expect(game.tokens.ids()).toEqual([]);
    expect(game.tokenEvents.drain()).toEqual([
      {
        type: 'TOKEN_REMOVED',
        payload: { tokenId: 'b:1:1', boardId: 'b', at: A },
      },
    ]);
  });

  it('REQ-CMD-01 changeTokenState emits TOKEN_STATE_CHANGED and keeps the instance', () => {
    const { game, map, a } = board();
    const token = tree();
    croupierOf(map).placeToken(map, a.coordinates, token);
    game.tokenEvents.drain();

    croupierOf(map).changeTokenState(map, { ...token, quantity: 3 });

    expect(tokenOn(map, a)).toBe(token);
    expect(token.quantity).toBe(3);
    expect(game.tokenEvents.drain()).toEqual([
      {
        type: 'TOKEN_STATE_CHANGED',
        payload: { tokenId: 'b:1:1', boardId: 'b', at: A, changed: ['quantity'] },
      },
    ]);
  });

  it('REQ-CMD-01 a state change that changes nothing emits nothing', () => {
    const { game, map, a } = board();
    const token = tree();
    croupierOf(map).placeToken(map, a.coordinates, token);
    game.tokenEvents.drain();

    croupierOf(map).changeTokenState(map, { ...token });

    expect(game.tokenEvents.size).toBe(0);
  });
});

describe('REQ-CMD-01 placement ends as PLACED or REFUSED, never as an exception', () => {
  const occupied = () => {
    const setup = board();
    croupierOf(setup.map).placeToken(setup.map, setup.a.coordinates, tree());
    croupierOf(setup.map).placeToken(setup.map, setup.b.coordinates, tree('b:2:1'));
    return { setup, before: stateOf(setup) };
  };

  it('REQ-CMD-01 placeToken on an occupied cell is refused without a change', () => {
    const { setup, before } = occupied();
    expect(croupierOf(setup.map).placeToken(setup.map, setup.a.coordinates, tree('b:x'))).toEqual(
      CELL_TAKEN,
    );
    expect(stateOf(setup)).toEqual(before);
  });

  it('REQ-CMD-01 restoreToken on an occupied cell is refused without a change', () => {
    const { setup, before } = occupied();
    expect(croupierOf(setup.map).restoreToken(setup.map, setup.a.coordinates, tree('b:x'))).toEqual(
      CELL_TAKEN,
    );
    expect(stateOf(setup)).toEqual(before);
  });

  it('REQ-CMD-01 placeNewToken on an occupied cell is refused and spends no id', () => {
    const { setup, before } = occupied();
    expect(croupierOf(setup.map).placeNewToken(setup.map, setup.a.coordinates, tree)).toEqual(
      CELL_TAKEN,
    );
    expect(stateOf(setup)).toEqual(before);
  });

  it('REQ-CMD-01 moveToken onto an occupied cell is refused without a change', () => {
    const { setup, before } = occupied();
    expect(croupierOf(setup.map).moveToken(setup.map, 'b:1:1', setup.b.coordinates)).toEqual(
      CELL_TAKEN,
    );
    expect(stateOf(setup)).toEqual(before);
  });

  it('REQ-CMD-01 a second token with a held id is refused', () => {
    const { game, map, a, b } = board();
    croupierOf(map).placeToken(map, a.coordinates, tree());

    expect(croupierOf(map).placeToken(map, b.coordinates, tree())).toEqual({
      kind: 'REFUSED',
      code: 'TOKEN_ID_TAKEN',
    });

    expect(game.placedOn('b:1:1')).toBe('b');
    expect(tokenOn(map, b)).toBeNull();
  });

  it('REQ-CMD-01 a token of a disabled kind is refused with its kind', () => {
    const setup = board(new Set());
    expect(croupierOf(setup.map).restoreToken(setup.map, setup.a.coordinates, tree())).toEqual({
      kind: 'REFUSED',
      tokenKind: HEXOBJECT_KEYS.TREE,
    });
    expect(setup.game.tokens.ids()).toEqual([]);
  });

  it('REQ-CMD-01 a command for a token that is not on the board fails as TOKEN_MISSING', () => {
    const { map, a } = board();
    expect(codeOf(() => croupierOf(map).moveToken(map, 'b:none', a.coordinates))).toBe(
      'TOKEN_MISSING',
    );
    expect(codeOf(() => croupierOf(map).removeToken(map, 'b:none'))).toBe('TOKEN_MISSING');
    expect(codeOf(() => croupierOf(map).changeTokenState(map, tree('b:none')))).toBe(
      'TOKEN_MISSING',
    );
  });
});

describe('REQ-CMD-01 tokens of a cell form one ordered stack', () => {
  it('REQ-CMD-01 a new token goes on top of a concealed one', () => {
    const setup = board();
    croupierOf(setup.map).placeToken(setup.map, setup.a.coordinates, concealed('b:t1'));

    croupierOf(setup.map).placeToken(setup.map, setup.a.coordinates, tree());

    expect(stackIds(setup, A)).toEqual(['b:t1', 'b:1:1']);
    expect(tokenOn(setup.map, setup.a)?.id).toBe('b:1:1');
    expect(concealedTokenOn(setup.map, setup.a)?.id).toBe('b:t1');
  });

  it('REQ-CMD-01 revealing a concealed token changes its state and not its place', () => {
    const setup = board();
    const hidden = concealed('b:t1');
    croupierOf(setup.map).placeToken(setup.map, setup.a.coordinates, hidden);

    croupierOf(setup.map).changeTokenState(setup.map, { ...hidden, concealed: undefined });

    expect(tokenOn(setup.map, setup.a)).toBe(hidden);
    expect(concealedTokenOn(setup.map, setup.a)).toBeNull();
    expect(stackIds(setup, A)).toEqual(['b:t1']);
  });
});

describe('REQ-CMD-02 only the croupier writes a placement', () => {
  it('REQ-CMD-02 a registry that no croupier opened refuses every write', () => {
    class ForeignRegistry extends TokenRegistry {}
    const map = new ForeignRegistry().adopt(
      new HexMapModel({ id: 'b', mapId: 'b', cells: [testCell(A)] }),
    );
    const { croupier } = testGame();

    expect(() => croupier.placeToken(map, A, tree())).toThrow(BoardNotLoadedError);
    expect(TokenRegistry.required(map).ids()).toEqual([]);
  });

  it('REQ-CMD-02 a board held by one game is not adopted by another', () => {
    const { game, map, a } = board();
    croupierOf(map).placeToken(map, a.coordinates, tree());

    expect(() => testGame().tokens.adopt(map)).toThrow(BoardHeldError);

    expect(game.placedOn('b:1:1')).toBe('b');
  });
});

describe('REQ-CMD-05 a restored board emits nothing', () => {
  it('REQ-CMD-05 restoreToken holds the token without an event', () => {
    const { game, map, a } = board();
    expect(croupierOf(map).restoreToken(map, a.coordinates, tree())).toEqual({ kind: 'PLACED' });
    expect(tokenOn(map, a)?.id).toBe('b:1:1');
    expect(game.tokenEvents.size).toBe(0);
  });
});
