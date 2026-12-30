import { afterEach, describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { parseCoordinateKey } from '../utils/hex-utils';
import { projectWorldForClient } from './client-projection';
import { drawnTokenChangesSchema } from './drawn-token-changes';
import {
  HERO,
  BOARD,
  TREE,
  OTHER_TREE,
  BOULDER,
  CAVE,
  PORTAL,
  FREE,
  idAt,
  silesia,
  opened,
  reload,
  tokenAt,
  remove,
  change,
  setQuantity,
  kindsOn,
  contentsOf,
  removal,
  savedWith,
} from './drawn-token-test-setup';
import { DRAWN_TOKEN_KINDS } from './enabled-token-kinds';
import { croupierOf, GameBoards } from './game-boards';
import { productionGame } from './game-boards-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { SaveDocumentInvalidError } from './save-document-error';
import { storedBoardOf } from './saved-board-test-setup';
import { deserializeWorldDocument } from './static-board-document';
import { tokenOnBoard } from './token-commands';
import { drawnChangesToSave, withTokensLaidOut } from './token-layout';

const drawnKinds = DRAWN_TOKEN_KINDS as Set<string>;

afterEach(() => {
  drawnKinds.add('tree');
});

describe('REQ-TF a removed drawn token stays removed', () => {
  it.each([
    { kind: 'tree', cell: TREE },
    { kind: 'boulder', cell: BOULDER },
    { kind: 'cave-entrance', cell: CAVE },
  ])('REQ-TF-041 REQ-TF-053 the $kind is absent after a reload', ({ kind, cell }) => {
    const world = silesia();
    remove(world, cell);

    const again = reload(world);

    expect(storedBoardOf(world).drawnChanges).toEqual([removal(cell, kind)]);
    expect(kindsOn(again, cell)).toEqual([]);
  });

  it('REQ-TF-041 a second layout of the same board does not bring the token back', () => {
    const world = silesia();
    remove(world, TREE);

    withTokensLaidOut(world, 'DRAWN');

    expect(tokenAt(world, TREE)).toBeNull();
  });

  it('REQ-TF-044 of two equal trees one is removed and the other keeps its own state', () => {
    const world = silesia();
    remove(world, TREE);
    setQuantity(world, OTHER_TREE, 3);

    const again = reload(world);

    expect(tokenAt(again, TREE)).toBeNull();
    expect(tokenAt(again, OTHER_TREE)).toEqual(tokenAt(world, OTHER_TREE));
    expect(tokenAt(again, '6:6')).toEqual(tokenAt(silesia(), '6:6'));
  });
});

describe('REQ-TF a changed drawn token keeps its state', () => {
  it('REQ-TF-042 REQ-TF-054 the save names only the changed fields', () => {
    const world = silesia();
    setQuantity(world, BOULDER, 1);

    expect(storedBoardOf(world).drawnChanges).toEqual([
      {
        change: 'CHANGED',
        id: idAt(BOULDER),
        hexobjectKey: 'boulder',
        state: { quantity: 1 },
      },
    ]);
    expect(tokenAt(reload(world), BOULDER)).toEqual(tokenAt(world, BOULDER));
  });

  it('REQ-TF-042 REQ-TF-053 a shared state field of the token is kept in the same record', () => {
    const world = silesia();
    croupierOf(world.map).changeTokenState(world.map, idAt(TREE), {
      ...tokenAt(world, TREE)!,
      quantity: 3,
      concealed: true,
    });

    expect(storedBoardOf(world).drawnChanges).toMatchObject([
      { state: { quantity: 3, concealed: true } },
    ]);
    expect(tokenAt(reload(world), TREE)).toEqual(tokenAt(world, TREE));
  });

  it('REQ-TF-042 a field that the drawing gives and the game clears stays cleared', () => {
    const world = silesia();
    change(world, CAVE, 'construction', { delveProfileId: undefined });

    const again = reload(world);

    expect(storedBoardOf(world).drawnChanges).toMatchObject([{ cleared: ['delveProfileId'] }]);
    expect(tokenAt(again, CAVE)).toEqual(tokenAt(world, CAVE));
    expect(tokenAt(again, CAVE)).not.toHaveProperty('construction.delveProfileId');
  });

  it('REQ-TF-043 a state that returns to the drawing leaves no record', () => {
    const world = silesia();
    setQuantity(world, BOULDER, 1);
    const again = reload(world);
    setQuantity(again, BOULDER, undefined);

    expect(storedBoardOf(again).drawnChanges).toEqual([]);
  });

  it('REQ-TF-044 a moved drawn token lies once, on its new cell', () => {
    const world = silesia();
    croupierOf(world.map).moveToken(world.map, idAt(TREE), parseCoordinateKey(FREE));

    const again = reload(world);

    expect(storedBoardOf(world).drawnChanges).toMatchObject([{ change: 'CHANGED', at: FREE }]);
    expect(kindsOn(again, TREE)).toEqual([]);
    expect(kindsOn(again, FREE)).toEqual(['tree']);
    expect(contentsOf(again)).toEqual(contentsOf(world));
  });
});

describe('REQ-TF-043 untouched drawn tokens come from the drawing', () => {
  it('REQ-TF-043 an untouched board has no record and names no drawn token', () => {
    const saved = storedBoardOf(silesia());

    expect(saved.drawnChanges).toEqual([]);
    expect(saved.stacks.flatMap(({ tokens }) => tokens.map(({ id }) => id))).toEqual([HERO]);
  });

  it('REQ-TF-043 a board that was never laid out says nothing about its drawn tokens', () => {
    const world = createServerWorld('silesia', BOARD, 'seed', HERO, NO_GEAR, productionGame());

    expect(drawnChangesToSave(world.map)).toBeNull();
  });

  it('REQ-TF-043 a loaded board that was not laid out keeps the records of its save', () => {
    const saved = savedWith(removal(TREE, 'tree'));

    const { map } = deserializeWorldDocument(saved, { sight: NO_GEAR, game: productionGame() });

    expect(drawnChangesToSave(map)).toEqual([removal(TREE, 'tree')]);
  });
});

describe('REQ-TF-048 a new token on the cell of a removed drawn token', () => {
  it('REQ-TF-048 only the new token lies there after a reload', () => {
    const world = silesia();
    remove(world, TREE);
    const placed = croupierOf(world.map).placeNewToken(world.map, parseCoordinateKey(TREE), (id) =>
      HexObjectFactory.create(id, 'boulder'),
    );
    expect(placed).toMatchObject({ kind: 'PLACED', token: { id: 'play:t1' } });

    const again = reload(reload(world));

    expect(kindsOn(again, TREE)).toEqual(['boulder']);
    expect(tokenOnBoard(again.map, 'play:t1')).not.toBeNull();
    expect(contentsOf(again)).toEqual(contentsOf(world));
  });
});

describe('REQ-TF-049 damaged changes are refused', () => {
  const changed = (extra: object) => ({
    change: 'CHANGED',
    id: idAt(TREE),
    hexobjectKey: 'tree',
    ...extra,
  });
  const cave = (extra: object) => ({
    change: 'CHANGED',
    id: idAt(CAVE),
    hexobjectKey: 'cave-entrance',
    ...extra,
  });
  const counted = changed({ state: { quantity: 2 } });
  const deferral = { ...removal(TREE, 'tree'), change: 'DEFERRED' };
  const boulder = { change: 'CHANGED', id: idAt(BOULDER), hexobjectKey: 'boulder' };
  const changedBoulder = { ...boulder, state: { quantity: 1 } };
  const movedBoulder = { ...boulder, at: FREE };

  it.each([
    { name: 'two equal changes', records: [counted, counted] },
    { name: 'two removals', records: [removal(TREE, 'tree'), removal(TREE, 'tree')] },
    { name: 'a removal and a change', records: [removal(TREE, 'tree'), counted] },
    { name: 'a wrong type', records: [changed({ state: { quantity: 'two' } })] },
    { name: 'an unknown field', records: [changed({ state: { reverse: 'log' } })] },
    { name: 'an unknown group field', records: [cave({ state: { construction: { side: 1 } } })] },
    { name: 'another group', records: [changed({ state: { construction: { integrity: 1 } } })] },
    { name: 'a new id', records: [changed({ state: { id: 'play:t9' } })] },
    { name: 'a new kind', records: [changed({ state: { hexobjectKey: 'boulder' } })] },
    { name: 'a new collision', records: [changed({ state: { collision: 'none' } })] },
    { name: 'a content field', records: [cave({ state: { construction: { lootTableId: 'x' } } })] },
    {
      name: 'the removed resource state',
      records: [changed({ state: { resource: { amount: 1 } } })],
    },
    { name: 'an empty resource state', records: [changed({ state: { resource: {} } })] },
    { name: 'a removed resource field cleared', records: [changed({ cleared: ['regrowAt'] })] },
    { name: 'no change at all', records: [changed({})] },
    { name: 'an empty state', records: [changed({ state: {} })] },
    { name: 'a wrong cell', records: [changed({ at: 'five' })] },
    { name: 'an unknown cleared field', records: [changed({ cleared: ['traits'] })] },
    {
      name: 'a field cleared twice',
      records: [cave({ cleared: ['delveProfileId', 'delveProfileId'] })],
    },
    { name: 'a cleared content value', records: [cave({ cleared: ['integrity'] })] },
    { name: 'an unknown word', records: [{ ...removal(TREE, 'tree'), change: 'LOST' }] },
    { name: 'an extra field', records: [{ ...removal(TREE, 'tree'), reason: 'cut' }] },
    { name: 'an unknown kind', records: [removal(TREE, 'pine')] },
    { name: 'another board', records: [{ ...removal(TREE, 'tree'), id: `camp-map:${TREE}` }] },
    { name: 'an id of a played token', records: [{ ...removal(TREE, 'tree'), id: 'play:t1' }] },
    { name: 'a move off the board', records: [changed({ at: '99:99' })] },
    { name: 'a move onto a changed boulder', records: [changed({ at: BOULDER }), changedBoulder] },
    { name: 'a move onto a moved boulder', records: [changed({ at: FREE }), movedBoulder] },
    { name: 'a deferral and a removal', records: [deferral, removal(TREE, 'tree')] },
    { name: 'a deferral with a state', records: [{ ...deferral, state: { quantity: 2 } }] },
    { name: 'a deferral of another kind', records: [{ ...deferral, hexobjectKey: 'boulder' }] },
    { name: 'a deferral of another board', records: [{ ...deferral, id: `camp-map:${TREE}` }] },
  ])('REQ-TF-049 $name makes a damaged save', ({ records }) => {
    expect(() => opened(savedWith(...records))).toThrow(SaveDocumentInvalidError);
  });

  it('REQ-TF-049 a content lock cannot be changed through a save', () => {
    const lock = {
      change: 'CHANGED',
      id: idAt(CAVE),
      hexobjectKey: 'cave-entrance',
      state: { construction: { isLocked: true } },
    };

    expect(() => opened(savedWith(lock))).toThrow(SaveDocumentInvalidError);
  });

  it('REQ-TF-045 REQ-TF-053 the record format does not limit a cell to one drawn token', () => {
    const stacked = ['a', 'b'].map((part) => ({
      ...removal(TREE, 'tree'),
      id: `${idAt(TREE)}:${part}`,
    }));

    expect(drawnTokenChangesSchema.safeParse(stacked).success).toBe(true);
  });
});

describe('REQ-TF-050 repeated reloads give the same world', () => {
  it('REQ-TF-050 five cycles keep every token, spend no id and tell no event', () => {
    const world = silesia();
    remove(world, TREE);
    setQuantity(world, BOULDER, 1);
    croupierOf(world.map).placeNewToken(world.map, parseCoordinateKey(TREE), (id) =>
      HexObjectFactory.create(id, 'boulder'),
    );
    const first = storedBoardOf(world);

    let again = world;
    for (let cycle = 0; cycle < 5; cycle += 1) {
      again = reload(again);
      const game = GameBoards.ofBoard(again.map);
      expect(contentsOf(again)).toEqual(contentsOf(world));
      expect(storedBoardOf(again)).toEqual(first);
      expect(game.tokenEvents.peek()).toEqual([]);
      expect(game.croupier.nextTokenSerial).toBe(1);
    }
  });
});

describe('REQ-TF-051 disabled content is no removal', () => {
  it('REQ-TF-051 a save made while trees are off records nothing and trees return', () => {
    const saved = storedBoardOf(silesia());
    drawnKinds.delete('tree');
    const off = opened(saved);
    expect(tokenAt(off, TREE)).toBeNull();

    const savedOff = storedBoardOf(off);
    drawnKinds.add('tree');

    expect(savedOff.drawnChanges).toEqual([]);
    expect(contentsOf(opened(savedOff))).toEqual(contentsOf(silesia()));
  });

  it('REQ-TF-051 earlier changes wait while the kind is off and then apply again', () => {
    const world = silesia();
    remove(world, TREE);
    setQuantity(world, OTHER_TREE, 3);
    const saved = storedBoardOf(world);
    drawnKinds.delete('tree');

    const savedOff = storedBoardOf(opened(saved));
    drawnKinds.add('tree');
    const back = opened(savedOff);

    expect(savedOff.drawnChanges).toEqual(saved.drawnChanges);
    expect(contentsOf(back)).toEqual(contentsOf(world));
  });

  it('REQ-TF-051 the portal switch keeps the changes of both tokens of one cell', () => {
    const off = silesia('REPLACEMENT');
    remove(off, PORTAL);
    const savedOff = storedBoardOf(off);

    const on = opened(savedOff);
    expect(kindsOn(on, PORTAL)).toEqual(['camping-entrance']);
    change(on, PORTAL, 'construction', { integrity: 5 });
    const savedOn = storedBoardOf(on);

    expect(savedOn.drawnChanges).toHaveLength(2);
    expect(kindsOn(opened(savedOn, { choice: 'REPLACEMENT' }), PORTAL)).toEqual([]);
    expect(tokenAt(opened(savedOn), PORTAL)).toMatchObject({ construction: { integrity: 5 } });
  });
});

describe('REQ-TF-052 the client learns nothing about saved changes', () => {
  it('REQ-TF-052 the projection of a reloaded board names no removed token', () => {
    const world = silesia();
    remove(world, TREE);

    const sent = JSON.stringify(projectWorldForClient(reload(world), 'PLAYER'));

    expect(sent).not.toContain(idAt(TREE));
    expect(sent).not.toMatch(/drawnChanges|REMOVED|CHANGED/);
  });

  it('REQ-TF-052 a generated board takes no change of drawn tokens', () => {
    const cave = createServerWorld('cave', 'cave-map', 'seed', HERO, NO_GEAR, productionGame());
    const saved = { ...storedBoardOf(cave), drawnChanges: [removal(TREE, 'tree')] };

    expect(() => opened(saved)).toThrow(SaveDocumentInvalidError);
  });
});
