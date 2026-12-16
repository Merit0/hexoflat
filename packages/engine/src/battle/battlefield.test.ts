import { describe, expect, it } from 'vitest';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { BATTLEFIELD_CRYPT_MODEL } from '../content/boards/models/battlefield-crypt';
import { battleDistance, hexNeighbours } from './hex-battle-geom';
import {
  battleRngSeed,
  battlefieldSeed,
  generateBattlefield,
  type Battlefield,
} from './battlefield';
import { coordinateKey } from '../utils/hex-utils';
import { parseCoordinateKey } from '../boards/board-cell-map';
import { fieldBoulders, fieldLooks } from './battle-test-setup';
import { battleBoardMapId } from './battle-field';
import { testGame } from '../world/game-boards-test-setup';

function count(field: Battlefield, terrain: string): number {
  return Object.values(fieldLooks(field.field)).filter((t) => t === terrain).length;
}

const CENTRE = { columnIndex: 9, rowIndex: 8 };

function isBorder(key: string, terrain: string): boolean {
  return terrain === 'wall' && battleDistance(parseCoordinateKey(key), CENTRE) >= 4;
}

function fieldHexes(field: Battlefield): string[] {
  return Object.entries(fieldLooks(field.field))
    .filter(([key, t]) => !isBorder(key, t))
    .map(([key]) => key);
}

function walkableConnected(field: Battlefield): boolean {
  const blocked = new Set(fieldBoulders(field.field).map((b) => coordinateKey(b.pos)));
  const open = Object.entries(fieldLooks(field.field))
    .filter(([key, t]) => t !== 'wall' && t !== 'saw' && !blocked.has(key))
    .map(([key]) => key);
  const openSet = new Set(open);
  const seen = new Set([open[0]]);
  const stack = [open[0]];
  while (stack.length) {
    for (const next of hexNeighbours(parseCoordinateKey(stack.pop()!)).map(coordinateKey)) {
      if (openSet.has(next) && !seen.has(next)) {
        seen.add(next);
        stack.push(next);
      }
    }
  }
  return seen.size === open.length;
}

function hasPushCombo(field: Battlefield): boolean {
  return Object.entries(fieldLooks(field.field))
    .filter(([, t]) => t === 'saw')
    .some(([key]) =>
      hexNeighbours(parseCoordinateKey(key)).some((n) =>
        ['oil', 'ledge'].includes(fieldLooks(field.field)[coordinateKey(n)] ?? ''),
      ),
    );
}

it('K6 derives a reproducible battle RNG seed from the private world and field seeds', () => {
  const fieldSeed = battlefieldSeed('enc-7', 0);
  const rngSeed = battleRngSeed('private-world-a', fieldSeed);
  expect(battleRngSeed('private-world-a', fieldSeed)).toBe(rngSeed);
  expect(battleRngSeed('private-world-b', fieldSeed)).not.toBe(rngSeed);
  expect(rngSeed).not.toBe(fieldSeed);
});

describe('REQ-ENC-006 battlefield', () => {
  it('builds the same board from the same squad and attempt', () => {
    const seed = battlefieldSeed('enc-7', 0);
    expect(generateBattlefield('crypt', seed, battleBoardMapId(seed))).toEqual(
      generateBattlefield('crypt', seed, battleBoardMapId(seed)),
    );
    expect(
      generateBattlefield(
        'crypt',
        battlefieldSeed('enc-7', 1),
        battleBoardMapId(battlefieldSeed('enc-7', 1)),
      ),
    ).not.toEqual(generateBattlefield('crypt', seed, battleBoardMapId(seed)));
  });

  it.skip('uses only the approved hexes: floor, the border wall and one or two saws', () => {
    for (let n = 0; n < 200; n++) {
      const seed = battlefieldSeed(`enc-${n}`, 0);
      const pipeline = runBoardPipeline(BATTLEFIELD_CRYPT_MODEL, {
        boardId: BATTLEFIELD_CRYPT_MODEL.id,
        seed,
        game: testGame(),
      });
      expect(pipeline.descriptor, seed).toMatchObject({ kind: 'RECIPE', seed });
      expect((pipeline.descriptor as { attempt: number }).attempt, seed).toBeLessThan(12);

      const field = generateBattlefield('crypt', seed, battleBoardMapId(seed));
      expect(count(field, 'saw'), seed).toBeGreaterThanOrEqual(1);
      expect(count(field, 'saw'), seed).toBeLessThanOrEqual(2);
      for (const terrain of ['ledge', 'rubble', 'oil'] as const) {
        expect(count(field, terrain), `${seed} ${terrain}`).toBe(0);
      }
      const pillars = Object.entries(fieldLooks(field.field)).filter(
        ([key, t]) => t === 'wall' && !isBorder(key, t),
      ).length;
      expect(pillars, seed).toBe(0);
      expect(fieldBoulders(field.field), seed).toEqual([]);
      expect(walkableConnected(field), seed).toBe(true);
    }
  });

  it.skip('is a natural hexagon of radius 4 centred on 0,0', () => {
    const field = generateBattlefield(
      'crypt',
      battlefieldSeed('enc-shape', 0),
      battleBoardMapId(battlefieldSeed('enc-shape', 0)),
    );
    const hexes = fieldHexes(field).map(parseCoordinateKey);
    expect(hexes.every((h) => battleDistance(h, CENTRE) <= 4)).toBe(true);
    expect(hexes.length).toBeLessThan(61);
    expect(hexes.length).toBeGreaterThanOrEqual(57);
    expect(fieldLooks(field.field)['9:8']).toBeDefined();
  });

  it.skip('is enclosed by a stone border on every seed', () => {
    for (let n = 0; n < 50; n++) {
      const field = generateBattlefield(
        'crypt',
        battlefieldSeed(`enc-${n}`, 0),
        battleBoardMapId(battlefieldSeed(`enc-${n}`, 0)),
      );
      const inner = fieldHexes(field).filter((key) => fieldLooks(field.field)[key] !== 'wall');
      for (const key of inner) {
        for (const next of hexNeighbours(parseCoordinateKey(key)).map(coordinateKey)) {
          expect(fieldLooks(field.field)[next], `${n} ${key}→${next}`).toBeDefined();
        }
      }
      const border = Object.entries(fieldLooks(field.field)).filter(([key, t]) => isBorder(key, t));
      expect(border.length, String(n)).toBeGreaterThan(0);
    }
  });
});
