import { describe, expect, it } from 'vitest';
import { getReachableTileDistances } from '../../hero-movement/reachable-range-service';
import { HEXOBJECT_KEYS } from '../../registry/hexobjects-registry';
import { locationRow, type LocationKey } from '../../registry/location-key';
import { coordinateKey, getHexNeighbors } from '../../utils/hex-utils';
import { RESOURCE_KINDS, PORTAL_KINDS } from '../../world/enabled-token-kinds';
import { exploreBoard } from '../../world/exploration-test-setup';
import { GameBoards } from '../../world/game-boards';
import { productionGame } from '../../world/game-boards-test-setup';
import { heroCellOf } from '../../world/hero-presence';
import {
  createServerWorldWithoutHero,
  withTestHeroBack,
} from '../../world/hero-presence-test-setup';
import { NO_GEAR } from '../../world/hero-sight-test-setup';
import type { ServerWorld } from '../../world/server-world';
import { tokensOnBoard } from '../../world/token-commands';
import { campObjectSpots } from './camp-object-spot';
import {
  layoutOfDrawing,
  withTokensLaidOut,
  type DrawnTokenChoice,
} from '../../world/token-layout';

const HERO = 'hero-1';

function openedBoard(board: LocationKey, choice: DrawnTokenChoice): ServerWorld {
  const world = createServerWorldWithoutHero(
    board,
    `${board}-map`,
    'seed',
    HERO,
    NO_GEAR,
    productionGame(),
  );
  return withTokensLaidOut(world, choice);
}

function laidOn(board: LocationKey, choice: DrawnTokenChoice) {
  const { map } = openedBoard(board, choice);
  const { tokens } = GameBoards.ofBoard(map);
  return tokensOnBoard(map)
    .filter(({ id }) => id !== HERO)
    .map((token) => ({ ...token, at: coordinateKey(tokens.placeOf(token.id)!.at) }));
}

function gateCellsOn(board: LocationKey, choice: DrawnTokenChoice): string[] {
  const { rows, legend } = locationRow(board).drawing!;
  return layoutOfDrawing({ rows, legend }, `${board}-map`, choice)
    .filter(({ drawnKind }) => PORTAL_KINDS.includes(drawnKind))
    .map(({ at, token }) => `${coordinateKey(at)} ${token.hexobjectKey}`);
}

function reachOf(board: LocationKey, choice: DrawnTokenChoice) {
  const { map, returnHex } = openedBoard(board, choice);
  exploreBoard(map);
  const start = heroCellOf({ map }) ?? returnHex!;
  return { map, reached: getReachableTileDistances(map, start, map.cells.length) };
}

const BOARDS: readonly { board: LocationKey; drawn: string[]; replaced: string[] }[] = [
  { board: 'camping', drawn: ['7:4 homeland-gate'], replaced: ['7:4 tree'] },
  {
    board: 'silesia',
    drawn: ['10:3 cave-entrance', '9:5 camping-entrance'],
    replaced: ['10:3 boulder', '9:5 tree'],
  },
  {
    board: 'silesia-north',
    drawn: ['10:4 heaven-portal', '13:11 cave-entrance'],
    replaced: ['10:4 boulder', '13:11 boulder'],
  },
  { board: 'silesia-west', drawn: [], replaced: [] },
  { board: 'silesia-east', drawn: [], replaced: [] },
  { board: 'silesia-south', drawn: ['11:3 cave-entrance'], replaced: ['11:3 boulder'] },
  { board: 'aurora', drawn: ['7:14 heaven-portal'], replaced: ['7:14 boulder'] },
];

const RESOURCES: readonly { board: LocationKey; tree: number; boulder: number }[] = [
  { board: 'camping', tree: 23, boulder: 0 },
  { board: 'silesia', tree: 80, boulder: 363 },
  { board: 'silesia-north', tree: 22, boulder: 556 },
  { board: 'silesia-west', tree: 38, boulder: 319 },
  { board: 'silesia-east', tree: 32, boulder: 429 },
  { board: 'silesia-south', tree: 106, boulder: 340 },
  { board: 'aurora', tree: 0, boulder: 0 },
];

const CHOICES = ['DRAWN', 'REPLACEMENT'] as const;
const EVERY_BOARD = RESOURCES.flatMap((row) => CHOICES.map((choice) => ({ ...row, choice })));

describe('REQ-GATE-044 the gates that lie on the real boards', () => {
  it.each(BOARDS)('REQ-GATE-044 $board holds only the gates $drawn', ({ board, drawn }) => {
    const gates = laidOn(board, 'DRAWN').filter(({ hexobjectKey }) =>
      PORTAL_KINDS.includes(hexobjectKey),
    );

    expect(gates.map(({ at, hexobjectKey }) => `${at} ${hexobjectKey}`)).toEqual(drawn);
  });

  it.each(BOARDS)('REQ-GATE-044 $board with portals OFF holds $replaced', (row) => {
    const laid = laidOn(row.board, 'REPLACEMENT');

    expect(gateCellsOn(row.board, 'REPLACEMENT')).toEqual(row.replaced);
    expect(laid.map(({ at, hexobjectKey }) => `${at} ${hexobjectKey}`)).toEqual(
      expect.arrayContaining(row.replaced),
    );
    expect(laid.filter(({ hexobjectKey }) => PORTAL_KINDS.includes(hexobjectKey))).toEqual([]);
  });
});

describe('REQ-RESOURCE-001 the trees and boulders of the drawing lie on the board', () => {
  it.each(RESOURCES)('REQ-RESOURCE-001 $board holds $tree trees and $boulder boulders', (row) => {
    const kinds = laidOn(row.board, 'DRAWN').map(({ hexobjectKey }) => hexobjectKey);

    expect(kinds.filter((kind) => kind === 'tree')).toHaveLength(row.tree);
    expect(kinds.filter((kind) => kind === 'boulder')).toHaveLength(row.boulder);
  });

  it('REQ-RESOURCE-001 silesia lays a tree at 5:5 and a boulder at 10:2', () => {
    expect(laidOn('silesia', 'DRAWN')).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ at: '5:5', hexobjectKey: 'tree', id: 'silesia-map:5:5' }),
        expect.objectContaining({ at: '10:2', hexobjectKey: 'boulder', id: 'silesia-map:10:2' }),
      ]),
    );
  });
});

describe('REQ-CAMP-OBJECT-001 the stash chest stands where the camp drawing has it', () => {
  const drawnSpots = campObjectSpots(HEXOBJECT_KEYS.STASH_CHEST).map(coordinateKey);

  it.each(CHOICES)('REQ-CAMP-OBJECT-001 the camp with %s holds the drawn chest', (choice) => {
    const chests = laidOn('camping', choice).filter(
      ({ hexobjectKey }) => hexobjectKey === HEXOBJECT_KEYS.STASH_CHEST,
    );

    expect(drawnSpots).toHaveLength(1);
    expect(chests.map(({ at }) => at)).toEqual(drawnSpots);
  });

  it.each(CHOICES)('REQ-CAMP-OBJECT-001 with %s the hero never stands on the chest', (choice) => {
    const world = openedBoard('camping', choice);

    withTestHeroBack(world);

    expect(drawnSpots).not.toContain(coordinateKey(heroCellOf(world)!));
    expect(reachOf('camping', choice).reached.has(drawnSpots[0])).toBe(false);
  });
});

describe('REQ-RESOURCE-002 a tree and a boulder block the hero', () => {
  it.each(EVERY_BOARD)('REQ-RESOURCE-002 $board with $choice has no route onto one', (row) => {
    const { reached, map } = reachOf(row.board, row.choice);
    const { tokens } = GameBoards.ofBoard(map);
    const resources = tokensOnBoard(map).filter(({ hexobjectKey }) =>
      RESOURCE_KINDS.includes(hexobjectKey),
    );

    for (const { id } of resources)
      expect(reached.has(coordinateKey(tokens.placeOf(id)!.at))).toBe(false);
  });
});

describe('REQ-RESOURCE-003 trees and boulders close no way', () => {
  it.each(EVERY_BOARD)('REQ-RESOURCE-003 $board with $choice keeps its ways open', (row) => {
    const { reached, map } = reachOf(row.board, row.choice);
    const { tokens } = GameBoards.ofBoard(map);
    const exits = map.cells.filter(({ mapConnector }) => mapConnector);
    const gates = tokensOnBoard(map)
      .filter(({ hexobjectKey }) => PORTAL_KINDS.includes(hexobjectKey))
      .map(({ id }) => tokens.placeOf(id)!.at);

    expect(exits.filter(({ coordinates }) => !reached.has(coordinateKey(coordinates)))).toEqual([]);
    for (const gate of gates)
      expect(getHexNeighbors(gate).some((hex) => reached.has(coordinateKey(hex)))).toBe(true);
  });
});
