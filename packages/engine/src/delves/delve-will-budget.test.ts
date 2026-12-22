import { describe, expect, it } from 'vitest';
import { contentKey } from '../content/content-keys';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { KNOWLEDGE_RULES } from '../knowledge/math';
import HexMapModel from '../map/models/hex-map-model';
import { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { asSquad, type SquadObject } from '../squads/squad-state';
import {
  measureDelveLegs,
  nominalActionWill,
  shortestBudgetRoute,
  type BudgetBoard,
} from './delve-will-budget';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testBoard, testCell } from '../world/game-boards-test-setup';
import { tokenIdOn, tokenOn } from '../world/token-commands';

const { CAVE_EXIT, CHEST, DELVE_DESCENT, LONE_SKELETON } = HEXOBJECT_KEYS;

const boardOfCell = new WeakMap<HexTileModel, HexMapModel>();

function tile(
  columnIndex: number,
  rowIndex: number,
  key?: THexobjectKey,
  overrides?: Record<string, unknown>,
): HexTileModel {
  const hex = testCell({ columnIndex, rowIndex });
  const board = testBoard({ cells: [hex] });
  boardOfCell.set(hex, board);
  if (key)
    putTestToken(
      board,
      hex,
      HexObjectFactory.create(fixtureTokenId(key, hex.coordinates), key, overrides),
    );
  return hex;
}

function boardOf(tiles: HexTileModel[]): HexMapModel {
  const map = testBoard({ cells: tiles });
  for (const hex of tiles) {
    const token = tokenOn(boardOfCell.get(hex)!, hex);
    if (token) putTestToken(map, hex, token);
  }
  return map;
}

function fightWill({ hexobjectKey }: SquadObject): number {
  return (
    nominalActionWill(hexobjectKey, EHexActionType.SCOUT) +
    nominalActionWill(hexobjectKey, EHexActionType.ATTACK)
  );
}

function exhaustiveBudget(board: BudgetBoard, from: HexTileModel, to: HexTileModel) {
  const costs: { steps: number; fightWill: number }[] = [];
  function visit(path: HexTileModel[], at: HexTileModel) {
    if (at === to) {
      const squads = new Set(path.flatMap((hex) => board.watches.get(hex) ?? []));
      costs.push({
        steps: path.length - 1,
        fightWill: [...squads].reduce((will, squad) => will + fightWill(squad), 0),
      });
      return;
    }
    for (const next of board.adjacent.get(at) ?? []) {
      if (board.walkable.has(next) && !path.includes(next)) visit([...path, next], next);
    }
  }
  visit([from], from);
  return costs.sort((a, b) => a.steps - b.steps || a.fightWill - b.fightWill)[0];
}

describe('REQ-BOARD-008 exact delve leg costs', () => {
  const [start, left, right, merge, end] = Array.from({ length: 5 }, (_, index) => tile(index, 2));
  const squadCell = (columnIndex: number) => {
    const hex = tile(columnIndex, 0, LONE_SKELETON);
    return asSquad(tokenOn(boardOfCell.get(hex)!, hex))!;
  };
  const a = squadCell(3);
  const b = squadCell(4);
  const walkable = new Set([start, left, right, merge, end]);

  it.each([
    ['left first', [left, right]],
    ['right first', [right, left]],
  ] as const)('pays 3 Will for the reused squad with %s', (_order, branches) => {
    const board: BudgetBoard = {
      map: testBoard(),
      adjacent: new Map([
        [start, [...branches]],
        [left, [merge]],
        [right, [merge]],
        [merge, [end]],
      ]),
      walkable,
      watches: new Map([
        [left, [a]],
        [right, [b]],
        [end, [b]],
      ]),
      squads: [a, b],
    };
    expect(shortestBudgetRoute(board, start, [end])).toEqual({
      steps: 3,
      fightWill: 3,
      squads: [b],
    });
  });

  it('matches exhaustive paths on a small board for each placement of two squad zones', () => {
    const adjacent = new Map([
      [start, [left, right]],
      [left, [start, right, merge]],
      [right, [start, left, merge]],
      [merge, [left, right, end]],
      [end, [merge]],
    ]);
    const tiles = [start, left, right, merge, end];
    const zoneCount = 2 ** tiles.length;
    for (let zoneA = 0; zoneA < zoneCount; zoneA += 1) {
      for (let zoneB = 0; zoneB < zoneCount; zoneB += 1) {
        const watches = new Map(
          tiles.map((hex, index) => [
            hex,
            [a, b].filter((_squad, group) => ([zoneA, zoneB][group] & (1 << index)) !== 0),
          ]),
        );
        const map = testBoard();
        const board: BudgetBoard = { map, adjacent, walkable, watches, squads: [a, b] };
        for (const arrival of [start, left]) {
          const expected = exhaustiveBudget(board, arrival, end);
          expect(shortestBudgetRoute(board, arrival, [end]), `${zoneA}:${zoneB}`).toMatchObject(
            expected,
          );
        }
      }
    }
  });

  it('includes every free arrival and opens the locked descent from the chest hex with its key', () => {
    const nearby = tile(1, 2);
    const farther = tile(0, 3);
    const chest = tile(2, 2, CHEST);
    const guard = tile(0, 1, LONE_SKELETON, { guards: tokenIdOn(boardOfCell.get(chest)!, chest)! });
    const map = boardOf([
      tile(0, 2, CAVE_EXIT),
      nearby,
      farther,
      chest,
      tile(3, 2, DELVE_DESCENT, { isLocked: true }),
      tile(4, 2, LONE_SKELETON),
      guard,
    ]);
    const will =
      nominalActionWill(CHEST, EHexActionType.OPEN) +
      nominalActionWill(DELVE_DESCENT, EHexActionType.ENTER) +
      fightWill(asSquad(tokenOn(map, guard))!);
    expect(measureDelveLegs(map, DELVE_DESCENT)).toEqual([
      { steps: 0, will, fights: 1 },
      { steps: 1, will: will + KNOWLEDGE_RULES.worldStepCost, fights: 1 },
    ]);
  });

  it('chooses a chest approach that reuses a squad on the way to the descent', () => {
    const chest = tile(3, 2, CHEST);
    const guard = tile(8, 2, LONE_SKELETON, { guards: tokenIdOn(boardOfCell.get(chest)!, chest)! });
    const repeated = tile(4, 3, contentKey('archer-watch'));
    const map = boardOf([
      tile(-1, 2, CAVE_EXIT),
      tile(0, 2),
      ...[0, 1, 2].map((column) => tile(column, 1)),
      ...[0, 1, 2].map((column) => tile(column, 3)),
      chest,
      tile(4, 2),
      tile(5, 2, DELVE_DESCENT, { isLocked: true }),
      tile(2, 0, contentKey('archer-watch')),
      repeated,
      guard,
    ]);
    const will =
      4 * KNOWLEDGE_RULES.worldStepCost +
      nominalActionWill(CHEST, EHexActionType.OPEN) +
      nominalActionWill(DELVE_DESCENT, EHexActionType.ENTER) +
      fightWill(asSquad(tokenOn(map, guard))!) +
      fightWill(asSquad(tokenOn(map, repeated))!);
    expect(measureDelveLegs(map, DELVE_DESCENT)).toEqual([{ steps: 4, will, fights: 2 }]);
  });
});
