import { describe, expect, it } from 'vitest';
import { EHexCollision } from '../abstraction/hexobject-abstraction';
import { STATIC_DRAWINGS, type StaticBoardDrawing } from '../content/boards';
import { validateBoardContent } from '../content/boards/validate-board-content';
import { EDimension } from '../dimensions/dimensions';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HexMapBuilder } from '../map/builders/hex-map-builder';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { BoardCatalogueError } from './board-catalogue-error';
import {
  blockedByToken,
  canEnter,
  canPlaceToken,
  cellIndexOf,
  freeCellNear,
  freeCellNearExit,
  freeCellNearObject,
  HERO_ARRIVAL,
  HERO_STEP,
  isCell,
  seenByHero,
  terrainPassable,
  type BoardCell,
} from './board-queries';
import { buildStaticBoard } from './build-static-board';
import { walledInExits, walledInGates } from './walled-in-gates';
import { fixtureTokenId } from './token-ids-test-setup';
import { putTestToken, testGame } from '../world/game-boards-test-setup';
import { boardCellsWithTokens } from '../world/token-commands';

const AT = { columnIndex: 2, rowIndex: 2 };
const SOLID = HEXOBJECT_KEYS.ROCK;
const LOOSE = HEXOBJECT_KEYS.DELVE_KEY;
const STANDABLE = HEXOBJECT_KEYS.GRAVE;
const GATE = HEXOBJECT_KEYS.HOMELAND_GATE;
const alwaysFirst = () => 0;
const alwaysLast = () => 0.999;

function cell(overrides: Partial<BoardCell> = {}): BoardCell {
  return { coordinates: AT, isRevealed: true, hexobject: null, terrain: 'ground', ...overrides };
}

const holding = (key: THexobjectKey) => HexObjectFactory.create(fixtureTokenId(key, AT), key);

function buildMap(width = 5, height = 5) {
  return new HexMapBuilder(testGame()).name('board-queries').width(width).height(height).build();
}

function placeAt(map: ReturnType<typeof buildMap>, at: typeof AT, key: THexobjectKey) {
  const tile = map.tiles.find((one) => coordinateKey(one.coordinates) === coordinateKey(at))!;
  putTestToken(map, tile, HexObjectFactory.create(fixtureTokenId(key, at), key));
  return tile;
}

function drawing(id: string, rows: string[]): StaticBoardDrawing {
  return {
    id,
    dimension: EDimension.EARTH,
    background: '',
    legend: { H: { hexobjectKey: GATE } },
    rows,
  };
}

const WALLED_GATE = drawing('walled-gate', ['~ ^ ^ ~', ' ^ H ^ ~', '~ ^ ^ ~']);
const OPEN_GATE = drawing('open-gate', ['~ ^ . ~', ' ^ H ^ ~', '~ ^ ^ ~']);
const WALLED_EXIT = drawing('walled-exit', ['~ ^ ^ ~', ' ^ > ^ ~', '~ ^ ^ ~']);
const OPEN_EXIT = drawing('open-exit', ['~ ^ . ~', ' ^ > ^ ~', '~ ^ ^ ~']);

describe('board queries: each condition', () => {
  it('isCell: a coordinate is a cell only when the board has it', () => {
    const cells = cellIndexOf(buildMap());
    expect(isCell(cells, AT)).toBe(true);
    expect(isCell(cells, { columnIndex: 99, rowIndex: 99 })).toBe(false);
  });

  it('terrainPassable: ground, rubble and ledge pass; water and mountain do not', () => {
    expect(terrainPassable(cell({ terrain: 'ground' }))).toBe(true);
    expect(terrainPassable(cell({ terrain: undefined }))).toBe(true);
    expect(terrainPassable(cell({ terrain: 'rubble' }))).toBe(true);
    expect(terrainPassable(cell({ terrain: 'water' }))).toBe(false);
    expect(terrainPassable(cell({ terrain: 'mountain' }))).toBe(false);
  });

  it('blockedByToken: a solid token, loot or a movement block blocks; a standable token does not', () => {
    expect(holding(SOLID).collision).toBe(EHexCollision.SOLID);
    expect(blockedByToken(cell({ hexobject: holding(SOLID) }))).toBe(true);
    expect(blockedByToken(cell({ movementBlocked: true }))).toBe(true);
    expect(blockedByToken(cell({ hexobject: holding(LOOSE) }))).toBe(true);
    expect(blockedByToken(cell({ hexobject: holding(STANDABLE) }))).toBe(false);
    expect(blockedByToken(cell())).toBe(false);
  });

  it('blockedByToken: the camp entrance blocks through its content collision', () => {
    expect(blockedByToken(cell({ hexobject: holding(HEXOBJECT_KEYS.CAMPING_ENTRANCE) }))).toBe(
      true,
    );
  });

  it('seenByHero: only a revealed cell is seen', () => {
    expect(seenByHero(cell())).toBe(true);
    expect(seenByHero(cell({ isRevealed: false }))).toBe(false);
  });

  it('canEnter: no cell is never enterable', () => {
    expect(canEnter(undefined, HERO_STEP)).toBe(false);
    expect(canEnter(null, HERO_ARRIVAL)).toBe(false);
  });

  it('canEnter HERO_STEP: needs a seen cell, passable terrain and no blocking token', () => {
    expect(canEnter(cell(), HERO_STEP)).toBe(true);
    expect(canEnter(cell({ isRevealed: false }), HERO_STEP)).toBe(false);
    expect(canEnter(cell({ terrain: 'water' }), HERO_STEP)).toBe(false);
    expect(canEnter(cell({ hexobject: holding(SOLID) }), HERO_STEP)).toBe(false);
    expect(canEnter(cell({ movementBlocked: true }), HERO_STEP)).toBe(false);
    expect(canEnter(cell({ hexobject: holding(LOOSE) }), HERO_STEP)).toBe(false);
    expect(canEnter(cell({ hexobject: holding(STANDABLE) }), HERO_STEP)).toBe(true);
  });

  it('canEnter HERO_ARRIVAL: the same conditions without the fog rule', () => {
    expect(canEnter(cell({ isRevealed: false }), HERO_ARRIVAL)).toBe(true);
    expect(canEnter(cell({ terrain: 'mountain' }), HERO_ARRIVAL)).toBe(false);
    expect(canEnter(cell({ hexobject: holding(SOLID) }), HERO_ARRIVAL)).toBe(false);
    expect(canEnter(cell({ movementBlocked: true }), HERO_ARRIVAL)).toBe(false);
  });

  it('REQ-PLACE-01 canPlaceToken LOOT_DROP: passable terrain and empty TOP', () => {
    expect(canPlaceToken(cell(), HEXOBJECT_KEYS.DELVE_KEY)).toBe(true);
    expect(canPlaceToken(cell({ hexobject: holding(LOOSE) }), HEXOBJECT_KEYS.DELVE_KEY)).toBe(
      false,
    );
    expect(canPlaceToken(cell({ terrain: 'water' }), HEXOBJECT_KEYS.DELVE_KEY)).toBe(false);
    expect(canPlaceToken(cell({ movementBlocked: true }), HEXOBJECT_KEYS.DELVE_KEY)).toBe(true);
    expect(canPlaceToken(cell({ terrain: undefined }), HEXOBJECT_KEYS.DELVE_KEY)).toBe(true);
    expect(
      canPlaceToken(cell({ hiddenObject: holding(LOOSE), exit: 'N' }), HEXOBJECT_KEYS.DELVE_KEY),
    ).toBe(true);
  });

  it('REQ-PLACE-02 canPlaceToken PORTAL: plain ground, no exit, empty TOP, no movement block', () => {
    expect(canPlaceToken(cell(), HEXOBJECT_KEYS.RETURN_PORTAL)).toBe(true);
    expect(canPlaceToken(cell({ terrain: 'rubble' }), HEXOBJECT_KEYS.RETURN_PORTAL)).toBe(false);
    expect(canPlaceToken(cell({ exit: 'N' }), HEXOBJECT_KEYS.RETURN_PORTAL)).toBe(false);
    expect(canPlaceToken(cell({ hexobject: holding(LOOSE) }), HEXOBJECT_KEYS.RETURN_PORTAL)).toBe(
      false,
    );
    expect(canPlaceToken(cell({ movementBlocked: true }), HEXOBJECT_KEYS.RETURN_PORTAL)).toBe(
      false,
    );
    expect(canPlaceToken(cell({ terrain: undefined }), HEXOBJECT_KEYS.RETURN_PORTAL)).toBe(false);
    expect(
      canPlaceToken(cell({ hiddenObject: holding(LOOSE) }), HEXOBJECT_KEYS.RETURN_PORTAL),
    ).toBe(true);
  });

  it('REQ-PLACE-03 canPlaceToken REGROWTH: empty TOP and no movement block on any terrain', () => {
    expect(canPlaceToken(cell(), HEXOBJECT_KEYS.TREE)).toBe(true);
    expect(canPlaceToken(cell({ terrain: 'water' }), HEXOBJECT_KEYS.TREE)).toBe(true);
    expect(canPlaceToken(cell({ hexobject: holding(LOOSE) }), HEXOBJECT_KEYS.TREE)).toBe(false);
    expect(canPlaceToken(cell({ movementBlocked: true }), HEXOBJECT_KEYS.TREE)).toBe(false);
    expect(
      canPlaceToken(cell({ exit: 'N', hiddenObject: holding(LOOSE) }), HEXOBJECT_KEYS.TREE),
    ).toBe(true);
  });

  it('REQ-PLACE-04 a token without placement restrictions still requires empty TOP', () => {
    expect(canPlaceToken(cell({ terrain: 'water', exit: 'N' }), STANDABLE)).toBe(true);
    const map = buildMap();
    const tile = placeAt(map, AT, SOLID);
    expect(canPlaceToken(tile, STANDABLE, boardCellsWithTokens(map))).toBe(false);
  });
});

describe('freeCellNear', () => {
  it('returns a neighbour, never the target cell itself', () => {
    const found = freeCellNear(buildMap(), AT)!;
    expect(coordinateKey(found)).not.toBe(coordinateKey(AT));
    expect(getHexNeighbors(AT).map(coordinateKey)).toContain(coordinateKey(found));
  });

  it('is stable without a generator and honours one when passed', () => {
    const map = buildMap();
    expect(freeCellNear(map, AT)).toEqual(freeCellNear(map, AT));
    expect(freeCellNear(map, AT, alwaysFirst)).not.toEqual(freeCellNear(map, AT, alwaysLast));
  });

  it.skip('skips solid neighbours whatever the generator draws', () => {
    const map = buildMap();
    const [survivor, ...blocked] = getHexNeighbors(AT);
    for (const at of blocked) placeAt(map, at, SOLID);
    expect(freeCellNear(map, AT, alwaysFirst)).toEqual(survivor);
    expect(freeCellNear(map, AT, alwaysLast)).toEqual(survivor);
  });

  it.skip('returns null when every neighbour is solid, or the target is off the board', () => {
    const map = buildMap();
    for (const at of getHexNeighbors(AT)) placeAt(map, at, SOLID);
    expect(freeCellNear(map, AT)).toBeNull();
    expect(freeCellNear(buildMap(), { columnIndex: 99, rowIndex: 99 })).toBeNull();
  });

  it('ignores neighbours that fall off the board', () => {
    const map = buildMap();
    const found = freeCellNear(map, { columnIndex: 0, rowIndex: 0 })!;
    expect(map.tiles.some((t) => coordinateKey(t.coordinates) === coordinateKey(found))).toBe(true);
  });
});

describe('freeCellNearObject', () => {
  it.skip('finds a cell beside the landmark', () => {
    const map = buildMap();
    placeAt(map, AT, GATE);
    const found = freeCellNearObject(map, GATE)!;
    expect(getHexNeighbors(AT).map(coordinateKey)).toContain(coordinateKey(found));
  });

  it('B12: never returns the landmark cell when it is walled in', () => {
    const map = buildMap();
    placeAt(map, AT, GATE);
    for (const at of getHexNeighbors(AT)) placeAt(map, at, SOLID);
    expect(freeCellNearObject(map, GATE)).toBeNull();
  });

  it.skip('returns null when the board has no such landmark, and tells two landmarks apart', () => {
    expect(freeCellNearObject(buildMap(), GATE)).toBeNull();
    const map = buildMap(7, 7);
    placeAt(map, { columnIndex: 1, rowIndex: 1 }, GATE);
    placeAt(map, { columnIndex: 5, rowIndex: 5 }, HEXOBJECT_KEYS.FIREPLACE);
    expect(coordinateKey(freeCellNearObject(map, GATE)!)).not.toBe(
      coordinateKey(freeCellNearObject(map, HEXOBJECT_KEYS.FIREPLACE)!),
    );
  });
});

describe('M11 a walled-in gate is a load error', () => {
  it.skip('B12: a static drawing whose gate has no standable neighbour fails at load', () => {
    expect(() => buildStaticBoard(WALLED_GATE, undefined, testGame())).toThrow(BoardCatalogueError);
    expect(() => buildStaticBoard(WALLED_GATE, undefined, testGame())).toThrow(
      /GATE_WALLED_IN: .*"walled-gate".*1:1/,
    );
  });

  it.skip('board content validation names the walled-in gate', () => {
    expect(() => validateBoardContent([...STATIC_DRAWINGS, WALLED_GATE])).toThrow(/GATE_WALLED_IN/);
  });

  it('a gate with one standable neighbour loads', () => {
    expect(walledInGates(buildStaticBoard(OPEN_GATE, undefined, testGame()).map)).toEqual([]);
  });

  it('every gate on every static drawing has a cell to stand on beside it', () => {
    for (const board of STATIC_DRAWINGS)
      expect(walledInGates(buildStaticBoard(board, undefined, testGame()).map)).toEqual([]);
  });
});

describe('M11 a walled-in exit is a load error', () => {
  it('a static drawing whose exit has no standable neighbour fails at load', () => {
    expect(() => buildStaticBoard(WALLED_EXIT, undefined, testGame())).toThrow(BoardCatalogueError);
    expect(() => buildStaticBoard(WALLED_EXIT, undefined, testGame())).toThrow(
      /EXIT_WALLED_IN: .*"walled-exit".*1:1/,
    );
  });

  it('an exit with one standable neighbour loads, and the hero lands beside it', () => {
    const { map } = buildStaticBoard(OPEN_EXIT, undefined, testGame());
    const exit = map.tiles.find((tile) => tile.exit)!;
    expect(walledInExits(map)).toEqual([]);
    expect(getHexNeighbors(exit.coordinates).map(coordinateKey)).toContain(
      coordinateKey(freeCellNearExit(map)!),
    );
  });

  it.skip('freeCellNearExit never returns the exit cell when it is walled in', () => {
    const map = buildMap();
    const exit = placeAt(map, AT, LOOSE);
    putTestToken(map, exit, null);
    exit.exit = 'N';
    for (const at of getHexNeighbors(AT)) placeAt(map, at, SOLID);
    expect(freeCellNearExit(map, 'N')).toBeNull();
    expect(freeCellNearExit(map)).toBeNull();
  });

  it('every exit on every static drawing has a cell to stand on beside it', () => {
    const maps = STATIC_DRAWINGS.map((board) => buildStaticBoard(board, undefined, testGame()).map);
    expect(maps.flatMap((map) => map.tiles.filter((tile) => tile.exit)).length).toBeGreaterThan(0);
    for (const map of maps) expect(walledInExits(map)).toEqual([]);
  });
});
