import { afterEach, describe, expect, it, vi } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { hexDistance, parseCoordinateKey } from '../utils/hex-utils';
import { projectWorldForClient } from './client-projection';
import {
  BOARD,
  setQuantity,
  contentsOf,
  FAR_FREE,
  FREE,
  HERO,
  idAt,
  idsAt,
  kindsOn,
  opened,
  OTHER_TREE,
  reload,
  BOULDER,
  silesia,
  TREE,
  deferral,
  move,
  played,
  put,
  savedWithPlayed,
  slots,
} from './drawn-token-test-setup';
import { DRAWN_TOKEN_KINDS } from './enabled-token-kinds';
import { exploreCells } from './exploration-test-setup';
import { croupierOf, GameBoards } from './game-boards';
import { heroCellOf } from './hero-presence';
import { testGame } from './game-boards-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { deserializeWorldDocument } from './static-board-document';
import { takeHeroAway, teleportHero } from './hero-presence-test-setup';
import { drawnAsBefore, drawBoulders, redraw } from './redraw-test-setup';
import { SaveDocumentInvalidError } from './save-document-error';
import type { SavedBoard } from './saved-board';
import { storedBoardOf } from './saved-board-test-setup';
import type { ServerWorld } from './server-world';
import { tokenCellOf, tokenOnBoard } from './token-commands';
import { withTokensLaidOut } from './token-layout';

vi.mock('../registry/location-key', async (importOriginal) =>
  (await import('./redrawn-location-test-setup')).withRedrawnSilesia(importOriginal),
);

const drawnKinds = DRAWN_TOKEN_KINDS as Set<string>;

afterEach(() => {
  drawnAsBefore();
  drawnKinds.add('tree');
});

describe('REQ-TF-089 a kind that is enabled later', () => {
  function boulderOnTreeCell(): SavedBoard {
    const saved = storedBoardOf(silesia());
    drawnKinds.delete('tree');
    const off = opened(saved);
    put(off, TREE, 'boulder');
    return storedBoardOf(off);
  }

  it('REQ-TF-089 the enabled tree is deferred on a taken cell and laid elsewhere', () => {
    const savedOff = boulderOnTreeCell();
    drawnKinds.add('tree');

    const on = opened(savedOff);

    expect(savedOff.drawnChanges).toEqual([]);
    expect(idsAt(on, TREE)).toEqual(played(1));
    expect(kindsOn(on, OTHER_TREE)).toEqual(['tree']);
    expect(storedBoardOf(on).drawnChanges).toEqual([deferral(TREE, 'tree')]);
  });

  it('REQ-TF-089 a deferral waits while the kind is off', () => {
    const savedOff = boulderOnTreeCell();
    drawnKinds.add('tree');
    const deferred = storedBoardOf(opened(savedOff));
    drawnKinds.delete('tree');
    const offAgain = opened(deferred);
    croupierOf(offAgain.map).removeToken(offAgain.map, 'play:t1');
    const saved = storedBoardOf(offAgain);
    drawnKinds.add('tree');

    expect(saved.drawnChanges).toEqual([deferral(TREE, 'tree')]);
    expect(kindsOn(opened(saved), TREE)).toEqual([]);
  });

  it('REQ-TF-091 a changed tree and a played boulder on one cell stay a damaged save', () => {
    const world = silesia();
    setQuantity(world, TREE, 2);
    const saved = storedBoardOf(world);
    drawnKinds.delete('tree');
    const off = opened(saved);
    put(off, TREE, 'boulder');
    const savedOff = storedBoardOf(off);
    drawnKinds.add('tree');

    expect(() => opened(savedOff)).toThrow(SaveDocumentInvalidError);
  });
});

describe('REQ-TF-090 the hero is placed on the reconciled layout', () => {
  const tree = parseCoordinateKey(FREE);

  it('REQ-TF-090 an admitted tree moves the hero to the nearest cell', () => {
    const world = silesia();
    teleportHero(world, tree);
    const saved = storedBoardOf(world);
    redraw({ [FREE]: 'A' });

    const again = opened(saved);

    expect(kindsOn(again, FREE)).toEqual(['tree']);
    expect(hexDistance(heroCellOf(again)!, tree)).toBe(1);
    expect(storedBoardOf(again).drawnChanges).toEqual([]);
  });

  it('REQ-TF-090 a deferred tree moves neither the hero nor the return cell', () => {
    const saved = savedWithPlayed('boulder');
    redraw({ [FREE]: 'A' });
    const world = opened(saved);
    croupierOf(world.map).removeToken(world.map, 'play:t1');
    teleportHero(world, tree);

    expect(heroCellOf(reload(world))).toEqual(tree);

    takeHeroAway(world);
    world.returnHex = tree;
    expect(reload(world).returnHex).toEqual(tree);
  });

  it('REQ-TF-090 the hero stays on a passable token that defers a newly drawn tree', () => {
    const saved = storedBoardOf(silesia());
    const at = parseCoordinateKey(FAR_FREE);
    const grave = HexObjectFactory.create('play:t1', 'grave');
    const stacks = saved.stacks.map((stack) => ({ ...stack, tokens: [grave, ...stack.tokens] }));
    redraw({ [FAR_FREE]: 'A' });

    const world = withTokensLaidOut(
      deserializeWorldDocument({ ...saved, stacks }, { sight: NO_GEAR, game: testGame() }),
      'DRAWN',
    );

    expect(idsAt(world, FAR_FREE)).toEqual(['play:t1', HERO]);
    expect(heroCellOf(world)).toEqual(at);
  });
});

describe('REQ-TF-095 TF-F25 open tokens above hidden ones', () => {
  const hide = (world: ServerWorld, id: string) =>
    croupierOf(world.map).changeTokenState(world.map, id, {
      ...tokenOnBoard(world.map, id)!,
      concealed: true,
    });

  it('REQ-TF-095 a played tree above a hidden drawn boulder comes back above it', () => {
    const world = silesia();
    hide(world, idAt(BOULDER));
    put(world, BOULDER, 'tree');
    exploreCells(world.map, parseCoordinateKey(BOULDER));

    const again = reload(reload(world));

    expect(idsAt(again, BOULDER)).toEqual([idAt(BOULDER), ...played(1)]);
    expect(contentsOf(again)).toEqual(contentsOf(world));
    const { tokens } = projectWorldForClient(again, 'PLAYER');
    expect(tokens.map(({ id }) => id)).toContain('play:t1');
    expect(JSON.stringify(tokens)).not.toContain(idAt(BOULDER));
  });

  it('REQ-TF-095 a drawn tree above a hidden played boulder comes back above it', () => {
    const world = silesia();
    put(world, FREE, 'boulder');
    hide(world, 'play:t1');
    move(world, idAt(TREE), FREE);

    const again = reload(reload(world));

    expect(idsAt(again, FREE)).toEqual([...played(1), idAt(TREE)]);
    expect(contentsOf(again)).toEqual(contentsOf(world));
  });

  it('REQ-TF-095 a drawn tree above a hidden boulder that the drawing names later', () => {
    const world = silesia();
    hide(world, idAt('12:8'));
    move(world, idAt(TREE), '12:8');

    const again = reload(world);

    expect(idsAt(again, '12:8')).toEqual([idAt('12:8'), idAt(TREE)]);
    expect(contentsOf(again)).toEqual(contentsOf(world));
  });

  it('REQ-TF-095 hidden and open boulders of one cell come back in their layers', () => {
    const base = storedBoardOf(silesia());
    drawBoulders(3);
    const world = opened(base);
    hide(world, slots(0)[0]);
    put(world, FREE, 'boulder', 3);

    const again = reload(world);

    expect(idsAt(again, FREE)).toEqual([...slots(0, 1, 2), ...played(1, 2, 3)]);
    expect(contentsOf(again)).toEqual(contentsOf(world));
  });

  it('REQ-TF-095 a newly drawn tree lies above a hidden played boulder', () => {
    const world = silesia();
    put(world, FREE, 'boulder');
    hide(world, 'play:t1');
    const saved = storedBoardOf(world);
    redraw({ [FREE]: 'A' });

    const again = opened(saved);

    expect(idsAt(again, FREE)).toEqual([...played(1), idAt(FREE)]);
    expect(storedBoardOf(again).drawnChanges).toEqual([]);
  });
});

describe('REQ-TF-091 damage stays visible after a redraw', () => {
  const boulder = (id: string) => HexObjectFactory.create(id, 'boulder');
  const tree = (id: string) => HexObjectFactory.create(id, 'tree');

  it.each([
    {
      name: 'two played tokens that cannot share a cell',
      tokens: [boulder('play:t1'), tree('play:t2')],
    },
    { name: 'one id twice', tokens: [boulder('play:t1'), boulder('play:t1')] },
    { name: 'the id of a drawn token', tokens: [boulder(idAt(FREE))] },
  ])('REQ-TF-091 $name is refused', ({ tokens }) => {
    const saved = storedBoardOf(silesia());
    redraw({ [FREE]: 'A' });
    const stacks = [...saved.stacks, { at: parseCoordinateKey(FREE), tokens }];

    expect(() => opened({ ...saved, stacks })).toThrow(SaveDocumentInvalidError);
  });

  it('REQ-TF-091 a deferral of another board is refused after a redraw', () => {
    const saved = storedBoardOf(silesia());
    redraw({ [FREE]: 'A' });
    const foreign = { ...deferral(FREE, 'tree'), id: `camp-map:${FREE}` };

    expect(() => opened({ ...saved, drawnChanges: [foreign] })).toThrow(SaveDocumentInvalidError);
  });

  it('REQ-TF-087 REQ-TF-091 every token has one place and one id after a conflict', () => {
    const saved = savedWithPlayed('boulder', 2);
    drawBoulders(5);
    const { map } = opened(saved);
    const ids = GameBoards.ofBoard(map).tokens.idsOn(map);

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => tokenCellOf(map, id) !== null)).toBe(true);
    expect(map.id).toBe(BOARD);
  });
});
