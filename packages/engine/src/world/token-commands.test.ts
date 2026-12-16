import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import HexMapModel from '../map/models/hex-map-model';
import { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { catalogueBoardSource, openBoard } from './open-board';
import { createServerWorld } from './hero-presence-test-setup';
import { deserializeWorldDocument, serializeWorldDocument } from './static-board-document';
import { HERO, inside, SEED } from './delve-world-test-setup';
import {
  changeTokenState,
  moveToken,
  placeToken,
  removeToken,
  restoreToken,
  TokenCommandError,
  tokenIdOn,
  tokenOn,
} from './token-commands';
import type { TokenActor } from './token-events';
import { testGame } from './game-boards-test-setup';
import { projectTokenEvents, visibleTokenSpots } from './client-token-events';

const A = { columnIndex: 1, rowIndex: 1 };
const B = { columnIndex: 2, rowIndex: 1 };

function board() {
  const game = testGame();
  const map = game.tokens.adopt(new HexMapModel());
  map.tokenIds = { boardId: 'b', next: 1 };
  const cells = [A, B].map((coordinates) => {
    const tile = new HexTileModel();
    tile.coordinates = coordinates;
    tile.tileId = `${coordinates.columnIndex}:${coordinates.rowIndex}`;
    return tile;
  });
  map.tiles = cells;
  const [a, b] = cells;
  return { game, map, a, b };
}

const tree = (id = 'b:1:1') => HexObjectFactory.create(id, HEXOBJECT_KEYS.TREE);

function snapshotOf(setup: ReturnType<typeof board>) {
  return {
    ids: setup.game.tokens.ids(),
    a: [tokenIdOn(setup.map, setup.a), tokenIdOn(setup.map, setup.a, 'COVERED')],
    b: [tokenIdOn(setup.map, setup.b), tokenIdOn(setup.map, setup.b, 'COVERED')],
    events: setup.game.tokenEvents.size,
  };
}

function codeOf(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof TokenCommandError ? error.code : String(error);
  }
}

describe('REQ-CMD-04 token notices use the visible endpoints of a command', () => {
  it('suppresses moves into or out of fog and keeps moves between visible hexes', () => {
    const { game, map, a, b } = board();
    a.isRevealed = true;
    placeToken('CROUPIER', map, a, tree());
    game.tokenEvents.drain();
    const visible = () => new Map([['b', visibleTokenSpots(map, 'FOGGED')]]);
    const move = (from: HexTileModel, to: HexTileModel) => {
      const before = visible();
      moveToken('PLAYER', map, { tile: from, layer: 'TOP' }, { tile: to, layer: 'TOP' });
      return projectTokenEvents(game.tokenEvents.drain(), before, visible());
    };

    expect(move(a, b)).toEqual([]);
    expect(move(b, a)).toEqual([]);
    b.isRevealed = true;
    expect(move(a, b).map(({ type }) => type)).toEqual(['TOKEN_MOVED']);
  });

  it('excludes the covered layer and strips private change fields', () => {
    const { game, map, a, b } = board();
    placeToken('CROUPIER', map, a, tree(), 'COVERED');
    a.isRevealed = true;
    const token = { ...tree('b:2:1'), alwaysVisible: true };
    placeToken('CROUPIER', map, b, token);
    const visible = () => new Map([['b', visibleTokenSpots(map, 'FOGGED')]]);
    const before = visible();
    changeTokenState('CROUPIER', map, b, { ...token, alwaysVisible: false });
    expect(projectTokenEvents(game.tokenEvents.drain(), before, visible())).toEqual([]);

    b.isRevealed = true;
    const revealed = visible();
    changeTokenState('CROUPIER', map, b, token);
    expect(projectTokenEvents(game.tokenEvents.drain(), revealed, visible())).toEqual([
      {
        type: 'TOKEN_STATE_CHANGED',
        payload: { actor: 'CROUPIER', tokenId: token.id, boardId: 'b', at: B, layer: 'TOP' },
      },
    ]);
  });
});

describe('REQ-CMD-01 each token command emits exactly one matching event', () => {
  it('REQ-CMD-01 placeToken by the croupier emits TOKEN_PLACED', () => {
    const setup = board();
    const token = tree();
    placeToken('CROUPIER', setup.map, setup.a, token);
    expect(tokenOn(setup.map, setup.a)).toBe(token);
    expect(setup.game.tokenEvents.drain()).toEqual([
      {
        type: 'TOKEN_PLACED',
        payload: { actor: 'CROUPIER', tokenId: 'b:1:1', boardId: 'b', at: A, layer: 'TOP' },
      },
    ]);
  });

  it('REQ-CMD-01 moveToken emits TOKEN_MOVED with from and to', () => {
    const setup = board();
    const token = tree();
    placeToken('CROUPIER', setup.map, setup.a, token);
    setup.game.tokenEvents.drain();
    moveToken(
      'PLAYER',
      setup.map,
      { tile: setup.a, layer: 'TOP' },
      { tile: setup.b, layer: 'TOP' },
    );
    expect(tokenOn(setup.map, setup.a)).toBeNull();
    expect(tokenOn(setup.map, setup.b)).toBe(token);
    expect(setup.game.tokens.ids()).toEqual(['b:1:1']);
    expect(setup.game.tokenEvents.drain()).toEqual([
      {
        type: 'TOKEN_MOVED',
        payload: {
          actor: 'PLAYER',
          tokenId: 'b:1:1',
          boardId: 'b',
          from: { at: A, layer: 'TOP' },
          to: { at: B, layer: 'TOP' },
        },
      },
    ]);
  });

  it('REQ-CMD-01 moveToken between the layers of one cell keeps the token object', () => {
    const setup = board();
    const hidden = tree('b:1:1:covered');
    placeToken('CROUPIER', setup.map, setup.a, hidden, 'COVERED');
    setup.game.tokenEvents.drain();
    moveToken(
      'CROUPIER',
      setup.map,
      { tile: setup.a, layer: 'COVERED' },
      { tile: setup.a, layer: 'TOP' },
    );
    expect(tokenOn(setup.map, setup.a)).toBe(hidden);
    expect(tokenOn(setup.map, setup.a, 'COVERED')).toBeNull();
    expect(setup.game.tokenEvents.drain().map(({ type }) => type)).toEqual(['TOKEN_MOVED']);
  });

  it('REQ-CMD-01 removeToken by the croupier emits TOKEN_REMOVED', () => {
    const setup = board();
    placeToken('CROUPIER', setup.map, setup.a, tree());
    setup.game.tokenEvents.drain();
    expect(removeToken('CROUPIER', setup.map, setup.a)?.id).toBe('b:1:1');
    expect(setup.game.tokens.ids()).toEqual([]);
    expect(setup.game.tokenEvents.drain()).toEqual([
      {
        type: 'TOKEN_REMOVED',
        payload: { actor: 'CROUPIER', tokenId: 'b:1:1', boardId: 'b', at: A, layer: 'TOP' },
      },
    ]);
  });

  it('REQ-CMD-01 changeTokenState emits TOKEN_STATE_CHANGED with the changed fields', () => {
    const setup = board();
    const token = tree();
    placeToken('CROUPIER', setup.map, setup.a, token);
    setup.game.tokenEvents.drain();
    const next = { ...token, quantity: 3 };
    changeTokenState('AI', setup.map, setup.a, next);
    expect(tokenOn(setup.map, setup.a)).toBe(next);
    expect(setup.game.tokenEvents.drain()).toEqual([
      {
        type: 'TOKEN_STATE_CHANGED',
        payload: {
          actor: 'AI',
          tokenId: 'b:1:1',
          boardId: 'b',
          at: A,
          layer: 'TOP',
          changed: ['quantity'],
        },
      },
    ]);
  });
});

describe('REQ-CMD-01 a command that changes nothing emits nothing', () => {
  it('REQ-CMD-01 a command that changes nothing emits nothing', () => {
    const setup = board();
    const token = tree();
    expect(removeToken('CROUPIER', setup.map, setup.a)).toBeNull();
    placeToken('CROUPIER', setup.map, setup.a, token);
    setup.game.tokenEvents.drain();
    changeTokenState('CROUPIER', setup.map, setup.a, { ...token });
    expect(setup.game.tokenEvents.size).toBe(0);
  });

  it('REQ-CMD-01 broken commands are refused before any change', () => {
    const setup = board();
    placeToken('CROUPIER', setup.map, setup.a, tree());
    const before = snapshotOf(setup);
    expect(codeOf(() => placeToken('CROUPIER', setup.map, setup.a, tree('b:x')))).toBe(
      'TOKEN_CELL_TAKEN',
    );
    expect(
      codeOf(() =>
        moveToken(
          'PLAYER',
          setup.map,
          { tile: setup.b, layer: 'TOP' },
          { tile: setup.a, layer: 'TOP' },
        ),
      ),
    ).toBe('TOKEN_MISSING');
    expect(codeOf(() => changeTokenState('CROUPIER', setup.map, setup.a, tree('b:other')))).toBe(
      'TOKEN_ID_CHANGED',
    );
    expect(snapshotOf(setup)).toEqual(before);
  });
});

describe('REQ-CMD-02 only the croupier places and removes tokens', () => {
  const actors: TokenActor[] = ['PLAYER', 'AI'];

  it.each(actors)('REQ-CMD-02 %s cannot place a token', (actor) => {
    const setup = board();
    const before = snapshotOf(setup);
    expect(codeOf(() => placeToken(actor, setup.map, setup.a, tree()))).toBe('TOKEN_ACTOR_REFUSED');
    expect(snapshotOf(setup)).toEqual(before);
  });

  it.each(actors)('REQ-CMD-02 %s cannot remove a token', (actor) => {
    const setup = board();
    placeToken('CROUPIER', setup.map, setup.a, tree());
    const before = snapshotOf(setup);
    expect(codeOf(() => removeToken(actor, setup.map, setup.a))).toBe('TOKEN_ACTOR_REFUSED');
    expect(tokenOn(setup.map, setup.a)?.id).toBe('b:1:1');
    expect(snapshotOf(setup)).toEqual(before);
  });
});

describe('REQ-CMD-05 layout is placed by the croupier, a restored board emits nothing', () => {
  it('REQ-CMD-05 restoreToken holds the token without an event', () => {
    const setup = board();
    restoreToken(setup.map, setup.a, 'TOP', tree());
    expect(tokenOn(setup.map, setup.a)?.id).toBe('b:1:1');
    expect(setup.game.tokenEvents.size).toBe(0);
  });

  it.skip('REQ-CMD-05 laying out a drawn board emits one TOKEN_PLACED by the croupier per token', () => {
    const game = testGame();
    const world = openBoard(catalogueBoardSource('silesia', 'silesia-1', SEED), {
      heroId: HERO,
      sight: NO_GEAR,
      game,
    });
    const events = game.tokenEvents.drain();
    const onBoard = world.map.tiles.flatMap((tile) =>
      [tokenIdOn(world.map, tile), tokenIdOn(world.map, tile, 'COVERED')].filter(
        (id): id is string => id !== null,
      ),
    );
    expect(new Set(events.map(({ type }) => type))).toEqual(new Set(['TOKEN_PLACED']));
    expect(new Set(events.map(({ payload }) => payload.actor))).toEqual(new Set(['CROUPIER']));
    expect(events.map(({ payload }) => payload.tokenId).sort()).toEqual(onBoard.sort());
  });

  it.skip.each(['static', 'delve'] as const)(
    'REQ-CMD-05 restoring a %s board from its document emits no event',
    (kind) => {
      const world =
        kind === 'static'
          ? createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame())
          : inside().run.world;
      const stored: unknown = JSON.parse(JSON.stringify(serializeWorldDocument(world)));
      const game = testGame();
      const loaded = deserializeWorldDocument(stored, { now: 0, sight: NO_GEAR, game });
      expect(loaded.map.tiles.some((tile) => tokenIdOn(loaded.map, tile) !== null)).toBe(true);
      expect(game.tokenEvents.size).toBe(0);
    },
  );
});
