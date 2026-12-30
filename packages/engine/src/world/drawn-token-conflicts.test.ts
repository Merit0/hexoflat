import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseCoordinateKey } from '../utils/hex-utils';
import type { DrawnTokenChange } from './drawn-token-changes';
import {
  setQuantity,
  contentsOf,
  FREE,
  idAt,
  idsAt,
  kindsOn,
  opened,
  OTHER_TREE,
  reload,
  remove,
  removal,
  silesia,
  tokenAt,
  TREE,
  deferral,
  move,
  played,
  put,
  savedWithPlayed,
  slots,
  PORTAL,
} from './drawn-token-test-setup';
import { DRAWN_TOKEN_KINDS } from './enabled-token-kinds';
import { croupierOf, GameBoards } from './game-boards';
import { teleportHero } from './hero-presence-test-setup';
import { drawnAsBefore, drawBoulders, redraw } from './redraw-test-setup';
import { storedBoardOf } from './saved-board-test-setup';
import type { ServerWorld } from './server-world';
import { withTokensLaidOut } from './token-layout';

vi.mock('../registry/location-key', async (importOriginal) =>
  (await import('./redrawn-location-test-setup')).withRedrawnSilesia(importOriginal),
);

const drawnKinds = DRAWN_TOKEN_KINDS as Set<string>;

afterEach(() => {
  drawnAsBefore();
  drawnKinds.add('tree');
});

const deferredSlots = (...indexes: number[]) =>
  slots(...indexes).map((id) => ({ change: 'DEFERRED', id, hexobjectKey: 'boulder' }));

describe('REQ-TF-082 REQ-TF-083 a played token meets a newly drawn token', () => {
  it.each([
    { symbol: 'A', drawn: 'tree', kind: 'boulder' },
    { symbol: 'R', drawn: 'boulder', kind: 'tree' },
    { symbol: 'A', drawn: 'tree', kind: 'tree' },
  ] as const)(
    'REQ-TF-082 REQ-TF-083 the played $kind stays and the drawn $drawn is deferred',
    ({ symbol, drawn, kind }) => {
      const saved = savedWithPlayed(kind);
      redraw({ [FREE]: symbol });

      const world = opened(saved);

      expect(idsAt(world, FREE)).toEqual(played(1));
      expect(kindsOn(world, FREE)).toEqual([kind]);
      expect(storedBoardOf(world).drawnChanges).toEqual([deferral(FREE, drawn)]);
      expect(contentsOf(reload(world))).toEqual(contentsOf(world));
    },
  );
});

describe('REQ-TF-085 REQ-TF-086 drawn boulders take the room that played boulders leave', () => {
  it.each([
    { playedCount: 2, drawn: 3, laid: [0, 1, 2], deferred: [] },
    { playedCount: 2, drawn: 5, laid: [0, 1, 2], deferred: [3, 4] },
    { playedCount: 5, drawn: 3, laid: [], deferred: [0, 1, 2] },
    { playedCount: 1, drawn: 1, laid: [0], deferred: [] },
  ])('REQ-TF-086 $playedCount played and $drawn drawn boulders', (row) => {
    const saved = savedWithPlayed('boulder', row.playedCount);
    drawBoulders(row.drawn);
    const serials = Array.from({ length: row.playedCount }, (_, index) => index + 1);

    const world = opened(saved);

    expect(idsAt(world, FREE)).toEqual([...slots(...row.laid), ...played(...serials)]);
    expect(storedBoardOf(world).drawnChanges).toEqual(deferredSlots(...row.deferred));
    expect(contentsOf(reload(reload(world)))).toEqual(contentsOf(world));
  });

  it('REQ-TF-084 REQ-TF-086 a changed drawn boulder is laid before its untouched neighbours', () => {
    const base = savedWithPlayed('boulder', 2);
    drawBoulders(5);
    const changed = {
      change: 'CHANGED',
      id: slots(4)[0],
      hexobjectKey: 'boulder',
      state: { quantity: 1 },
    } as DrawnTokenChange;

    const world = opened({ ...base, drawnChanges: [changed] });

    expect(idsAt(world, FREE)).toEqual([...slots(0, 1, 4), ...played(1, 2)]);
    expect(tokenAt(world, `${FREE}#4`)).toMatchObject({ quantity: 1 });
    expect(storedBoardOf(world).drawnChanges).toEqual([...deferredSlots(2, 3), changed]);
    expect(contentsOf(reload(world))).toEqual(contentsOf(world));
  });

  it('REQ-TF-086 a removed slot takes no room', () => {
    const base = savedWithPlayed('boulder', 2);
    drawBoulders(5);
    const gone = {
      change: 'REMOVED',
      id: slots(1)[0],
      hexobjectKey: 'boulder',
    } as DrawnTokenChange;

    const world = opened({ ...base, drawnChanges: [gone] });

    expect(idsAt(world, FREE)).toEqual([...slots(0, 2, 3), ...played(1, 2)]);
    expect(storedBoardOf(world).drawnChanges).toEqual([gone, ...deferredSlots(4)]);
  });
});

describe('REQ-TF-084 changed and moved drawn tokens are saved progress', () => {
  it('REQ-TF-084 a moved tree keeps its cell and the boulder drawn there is deferred', () => {
    const world = silesia();
    move(world, idAt(TREE), FREE);
    setQuantity(world, TREE, 2);
    const saved = storedBoardOf(world);
    redraw({ [FREE]: 'R' });

    const again = opened(saved);

    expect(idsAt(again, FREE)).toEqual([idAt(TREE)]);
    expect(tokenAt(again, TREE)).toMatchObject({ quantity: 2 });
    expect(storedBoardOf(again).drawnChanges).toEqual([
      ...saved.drawnChanges,
      deferral(FREE, 'boulder'),
    ]);
  });

  it('REQ-TF-087 a moved tree wins over a boulder that the drawing names before it', () => {
    const world = silesia();
    move(world, idAt(TREE), '7:2');
    const saved = storedBoardOf(world);
    redraw({ '7:2': 'R' });

    expect(idsAt(opened(saved), '7:2')).toEqual([idAt(TREE)]);
  });

  it('REQ-TF-084 a changed tree keeps its state beside an unrelated conflict', () => {
    const world = silesia();
    setQuantity(world, TREE, 2);
    remove(world, OTHER_TREE);
    put(world, FREE, 'boulder');
    const saved = storedBoardOf(world);
    redraw({ [FREE]: 'A' });

    const again = opened(saved);

    expect(tokenAt(again, TREE)).toMatchObject({ quantity: 2 });
    expect(tokenAt(again, OTHER_TREE)).toBeNull();
    expect(storedBoardOf(again).drawnChanges).toEqual([
      ...saved.drawnChanges,
      deferral(FREE, 'tree'),
    ]);
  });

  it('REQ-TF-084 a tree whose new cell is gone waits when its own cell is taken', () => {
    const world = silesia();
    move(world, idAt(TREE), FREE);
    put(world, TREE, 'boulder');
    const saved = storedBoardOf(world);
    const warnings: string[] = [];
    redraw({ [FREE]: '~' });

    const again = opened(saved, { warnings });

    expect(idsAt(again, TREE)).toEqual(played(1));
    expect(warnings).toHaveLength(1);
    expect(storedBoardOf(again).drawnChanges).toEqual([deferral(TREE, 'tree')]);
  });
});

describe('REQ-TF-087 the result does not depend on the order of the save', () => {
  it('REQ-TF-087 reversed stacks and changes give the same world', () => {
    const world = silesia();
    put(world, FREE, 'boulder', 2);
    put(world, '5:8', 'boulder');
    move(world, idAt(TREE), '8:8');
    remove(world, OTHER_TREE);
    const saved = storedBoardOf(world);
    redraw(
      { [FREE]: 'S', '5:8': 'A', '8:8': 'R' },
      { S: { hexobjectKey: 'boulder', instances: 5 } },
    );

    const forward = opened(saved);
    const backward = opened({
      ...saved,
      stacks: [...saved.stacks].reverse(),
      drawnChanges: [...saved.drawnChanges].reverse(),
    });

    expect(contentsOf(backward)).toEqual(contentsOf(forward));
    expect(idsAt(backward, FREE)).toEqual(idsAt(forward, FREE));
    expect(storedBoardOf(backward).drawnChanges).toEqual(storedBoardOf(forward).drawnChanges);
  });
});

describe('REQ-TF-088 a deferral lasts for the drawing that made it', () => {
  function freedAfterConflict(): ServerWorld {
    const saved = savedWithPlayed('boulder');
    redraw({ [FREE]: 'A' });
    const world = opened(saved);
    croupierOf(world.map).removeToken(world.map, 'play:t1');
    return world;
  }

  it('REQ-TF-088 the drawn tree stays away over five reloads of a freed cell', () => {
    const world = freedAfterConflict();
    const first = storedBoardOf(world);

    let again = world;
    for (let cycle = 0; cycle < 5; cycle += 1) {
      again = reload(again);
      expect(kindsOn(again, FREE)).toEqual([]);
      expect(storedBoardOf(again)).toEqual(first);
      expect(contentsOf(again)).toEqual(contentsOf(world));
      expect(GameBoards.ofBoard(again.map).tokenEvents.peek()).toEqual([]);
    }
    expect(first.drawnChanges).toEqual([deferral(FREE, 'tree')]);
  });

  it('REQ-TF-088 a second layout of the open board does not lay the deferred tree', () => {
    const world = freedAfterConflict();

    withTokensLaidOut(world, 'DRAWN');

    expect(kindsOn(world, FREE)).toEqual([]);
  });

  it('REQ-TF-088 deferred boulders do not fill a stack that the player uses up', () => {
    const saved = savedWithPlayed('boulder', 2);
    drawBoulders(5);
    const world = opened(saved);
    croupierOf(world.map).removeToken(world.map, 'play:t1');
    remove(world, FREE);

    const again = reload(reload(world));

    expect(idsAt(again, FREE)).toEqual([...slots(1, 2), ...played(2)]);
  });

  it('REQ-TF-088 a new drawing offers a deferred tree again but not a removed one', () => {
    const world = freedAfterConflict();
    remove(world, TREE);
    const saved = storedBoardOf(world);
    redraw({ [FREE]: 'A', '8:8': 'R' });

    const again = opened(saved);

    expect(idsAt(again, FREE)).toEqual([idAt(FREE)]);
    expect(kindsOn(again, TREE)).toEqual([]);
    expect(storedBoardOf(again).drawnChanges).toEqual([removal(TREE, 'tree')]);
  });

  it('REQ-TF-088 a new drawing defers the tree again while the cell is taken', () => {
    const saved = savedWithPlayed('boulder');
    redraw({ [FREE]: 'A' });
    const deferred = storedBoardOf(opened(saved));
    redraw({ [FREE]: 'A', '8:8': 'R' });

    const again = opened(deferred);

    expect(idsAt(again, FREE)).toEqual(played(1));
    expect(storedBoardOf(again).drawnChanges).toEqual([deferral(FREE, 'tree')]);
  });

  it('REQ-TF-088 a deferral of a token that is no longer drawn ends with a warning', () => {
    const saved = savedWithPlayed('boulder');
    redraw({ [FREE]: 'A' });
    const deferred = storedBoardOf(opened(saved));
    const warnings: string[] = [];
    drawnAsBefore();

    const again = opened(deferred, { warnings });

    expect(warnings).toHaveLength(1);
    expect(storedBoardOf(again).drawnChanges).toEqual([]);
  });
});

describe('REQ-TF-088 the portal switch is no new drawing', () => {
  const variants = [
    { change: 'DEFERRED', id: idAt(FREE), hexobjectKey: 'camping-entrance' },
    { change: 'DEFERRED', id: idAt(FREE), hexobjectKey: 'tree', replaces: 'camping-entrance' },
  ];

  it.each(['DRAWN', 'REPLACEMENT'] as const)(
    'REQ-TF-088 a gate deferred with %s leaves the freed cell empty for both choices',
    (choice) => {
      const saved = savedWithPlayed('boulder');
      redraw({ [FREE]: 'C', [PORTAL]: '.' });
      const world = opened(saved, { choice });
      croupierOf(world.map).removeToken(world.map, 'play:t1');
      teleportHero(world, parseCoordinateKey(FREE));
      const freed = storedBoardOf(world);

      expect(freed.drawnChanges).toEqual(variants);
      expect(kindsOn(opened(freed, { choice: 'DRAWN' }), FREE)).toEqual(['hero']);
      expect(kindsOn(opened(freed, { choice: 'REPLACEMENT' }), FREE)).toEqual(['hero']);
    },
  );
});
