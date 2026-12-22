import { describe, expect, it } from 'vitest';
import { EHexCollision } from '../abstraction/hexobject-abstraction';
import { cellBlocked, type BoardCell } from '../boards/board-queries';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { testBoard, putTestToken } from './game-boards-test-setup';
import { canPlaceToken, freeCellNearObject, tokenCellsOf } from './token-cells';
import { boardCellsWithTokens } from './token-commands';
import { fixtureTokenId } from './token-ids-test-setup';

const AT = { columnIndex: 2, rowIndex: 2 };
const SOLID = HEXOBJECT_KEYS.ROCK;
const LOOSE = HEXOBJECT_KEYS.DELVE_KEY;
const STANDABLE = HEXOBJECT_KEYS.GRAVE;
const GATE = HEXOBJECT_KEYS.HOMELAND_GATE;

function cell(overrides: Partial<BoardCell> = {}): BoardCell {
  return { coordinates: AT, isRevealed: true, terrain: 'ground', ...overrides };
}

const holding = (key: THexobjectKey) => HexObjectFactory.create(fixtureTokenId(key, AT), key);

const under = (...keys: THexobjectKey[]) => tokenCellsOf([cell()], () => keys.map(holding));

const concealing = (key: THexobjectKey) =>
  tokenCellsOf([cell()], () => [{ ...holding(key), concealed: true }]);

function buildMap(width = 5, height = 5) {
  return testBoard({ id: 'token-cells', width, height });
}

function placeAt(map: ReturnType<typeof buildMap>, at: typeof AT, key: THexobjectKey) {
  const tile = map.tileAt(at)!;
  putTestToken(map, tile, HexObjectFactory.create(fixtureTokenId(key, at), key));
  return tile;
}

describe('tokens decide which board cells are occupied', () => {
  it('cellBlocked: a solid token, loot or a movement block blocks; a standable token does not', () => {
    expect(holding(SOLID).collision).toBe(EHexCollision.SOLID);
    expect(cellBlocked(cell(), 'PLAYER', under(SOLID))).toBe(true);
    expect(cellBlocked(cell({ movementBlocked: true }))).toBe(true);
    expect(cellBlocked(cell(), 'PLAYER', under(LOOSE))).toBe(true);
    expect(cellBlocked(cell(), 'PLAYER', under(STANDABLE))).toBe(false);
    expect(cellBlocked(cell())).toBe(false);
  });

  it('cellBlocked: the camp entrance blocks through its content collision', () => {
    expect(cellBlocked(cell(), 'PLAYER', under(HEXOBJECT_KEYS.CAMPING_ENTRANCE))).toBe(true);
  });
});

describe('REQ-PLACE what a cell accepts', () => {
  it('REQ-PLACE-01 canPlaceToken LOOT_DROP: passable terrain and no visible token', () => {
    expect(canPlaceToken(cell(), HEXOBJECT_KEYS.DELVE_KEY, under())).toBe(true);
    expect(canPlaceToken(cell(), HEXOBJECT_KEYS.DELVE_KEY, under(LOOSE))).toBe(false);
    expect(canPlaceToken(cell({ terrain: 'water' }), HEXOBJECT_KEYS.DELVE_KEY, under())).toBe(
      false,
    );
    expect(canPlaceToken(cell({ movementBlocked: true }), HEXOBJECT_KEYS.DELVE_KEY, under())).toBe(
      true,
    );
    expect(canPlaceToken(cell({ terrain: undefined }), HEXOBJECT_KEYS.DELVE_KEY, under())).toBe(
      true,
    );
    expect(canPlaceToken(cell({ exit: 'N' }), HEXOBJECT_KEYS.DELVE_KEY, concealing(LOOSE))).toBe(
      true,
    );
  });

  it('REQ-PLACE-02 canPlaceToken PORTAL: plain ground, no exit, no visible token, no movement block', () => {
    expect(canPlaceToken(cell(), HEXOBJECT_KEYS.RETURN_PORTAL, under())).toBe(true);
    expect(canPlaceToken(cell({ terrain: 'rubble' }), HEXOBJECT_KEYS.RETURN_PORTAL, under())).toBe(
      false,
    );
    expect(canPlaceToken(cell({ exit: 'N' }), HEXOBJECT_KEYS.RETURN_PORTAL, under())).toBe(false);
    expect(canPlaceToken(cell(), HEXOBJECT_KEYS.RETURN_PORTAL, under(LOOSE))).toBe(false);
    expect(
      canPlaceToken(cell({ movementBlocked: true }), HEXOBJECT_KEYS.RETURN_PORTAL, under()),
    ).toBe(false);
    expect(canPlaceToken(cell({ terrain: undefined }), HEXOBJECT_KEYS.RETURN_PORTAL, under())).toBe(
      false,
    );
    expect(canPlaceToken(cell(), HEXOBJECT_KEYS.RETURN_PORTAL, concealing(LOOSE))).toBe(true);
  });

  it('REQ-PLACE-03 canPlaceToken REGROWTH: no visible token and no movement block on any terrain', () => {
    expect(canPlaceToken(cell(), HEXOBJECT_KEYS.TREE, under())).toBe(true);
    expect(canPlaceToken(cell({ terrain: 'water' }), HEXOBJECT_KEYS.TREE, under())).toBe(true);
    expect(canPlaceToken(cell(), HEXOBJECT_KEYS.TREE, under(LOOSE))).toBe(false);
    expect(canPlaceToken(cell({ movementBlocked: true }), HEXOBJECT_KEYS.TREE, under())).toBe(
      false,
    );
    expect(canPlaceToken(cell({ exit: 'N' }), HEXOBJECT_KEYS.TREE, concealing(LOOSE))).toBe(true);
  });

  it('REQ-PLACE-04 a token without placement restrictions still requires no visible token', () => {
    expect(canPlaceToken(cell({ terrain: 'water', exit: 'N' }), STANDABLE, under())).toBe(true);
    const map = buildMap();
    const tile = placeAt(map, AT, SOLID);
    expect(canPlaceToken(tile, STANDABLE, boardCellsWithTokens(map))).toBe(false);
  });
});

describe('freeCellNearObject', () => {
  it('finds a cell beside the landmark', () => {
    const map = buildMap();
    placeAt(map, AT, GATE);
    const found = freeCellNearObject(boardCellsWithTokens(map), GATE)!;
    expect(getHexNeighbors(AT).map(coordinateKey)).toContain(coordinateKey(found));
  });

  it('B12: never returns the landmark cell when it is walled in by tokens', () => {
    const map = buildMap();
    placeAt(map, AT, GATE);
    for (const at of getHexNeighbors(AT)) placeAt(map, at, SOLID);
    expect(freeCellNearObject(boardCellsWithTokens(map), GATE)).toBeNull();
  });

  it('returns null when the board has no such landmark, and tells two landmarks apart', () => {
    expect(freeCellNearObject(boardCellsWithTokens(buildMap()), GATE)).toBeNull();
    const map = buildMap(7, 7);
    placeAt(map, { columnIndex: 1, rowIndex: 1 }, GATE);
    placeAt(map, { columnIndex: 5, rowIndex: 5 }, HEXOBJECT_KEYS.FIREPLACE);
    expect(coordinateKey(freeCellNearObject(boardCellsWithTokens(map), GATE)!)).not.toBe(
      coordinateKey(freeCellNearObject(boardCellsWithTokens(map), HEXOBJECT_KEYS.FIREPLACE)!),
    );
  });
});
