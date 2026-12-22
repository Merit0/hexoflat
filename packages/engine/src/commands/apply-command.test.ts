import { exploreBoard } from '../world/exploration-test-setup';
import { describe, expect, it } from 'vitest';
import type HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { EHexActionType } from '../enums/hex-action-type';
import { applyCommand } from './apply-command';
import { buildHero, createContext, toState } from './command-test-context';
import type { HexEngineCommand } from './hex-engine-commands';
import { testBoard } from '../world/game-boards-test-setup';

function buildMap(): HexMapModel {
  return testBoard({ id: 'test', width: 2, height: 1 });
}

function buildMovementMap(): HexMapModel {
  const map = testBoard({ id: 'movement-test', width: 3, height: 3 });
  exploreBoard(map);
  return map;
}

describe('applyCommand: START_HEX_ACTION', () => {
  it('rejects when there is no tile at the given coordinates', () => {
    const map = buildMap();
    const ctx = createContext();
    const coordinates = { columnIndex: 99, rowIndex: 99 };

    const command: HexEngineCommand = {
      type: 'START_HEX_ACTION',
      payload: {
        heroId: 'hero-1',
        coordinates,
        actionType: EHexActionType.CUT,
        toolKey: HEXOBJECT_KEYS.AXE,
        now: 0,
      },
    };

    const result = applyCommand(toState(map), command, ctx);

    expect(result.events).toEqual([
      {
        type: 'HEX_ACTION_START_REJECTED',
        payload: {
          coordinates,
          actionType: EHexActionType.CUT,
          message: 'No tile at coordinates.',
        },
      },
    ]);
  });

  it('throws on an invalid command payload', () => {
    const map = buildMap();
    const ctx = createContext();
    const command = {
      type: 'START_HEX_ACTION',
      payload: {
        coordinates: { columnIndex: 0, rowIndex: 0 },
        actionType: 'NOT_A_REAL_ACTION',
        toolKey: HEXOBJECT_KEYS.AXE,
      },
    } as unknown as HexEngineCommand;

    expect(() => applyCommand(toState(map), command, ctx)).toThrow();
  });
});

describe('applyCommand: MOVE_HERO', () => {
  it('moves the hero along the shortest path and emits HERO_MOVED', () => {
    const map = buildMovementMap();
    const hero = buildHero();
    const ctx = createContext();
    const target = { columnIndex: 1, rowIndex: 0 };

    const command: HexEngineCommand = {
      type: 'MOVE_HERO',
      payload: { heroId: hero.id, target },
    };

    const result = applyCommand(toState(map, { [hero.id]: hero }), command, ctx);

    expect(result.events).toEqual([
      {
        type: 'HERO_MOVED',
        payload: {
          heroId: hero.id,
          path: [
            { columnIndex: 0, rowIndex: 0 },
            { columnIndex: 1, rowIndex: 0 },
          ],
          heroSteps: 1,
        },
      },
    ]);
    expect(hero.coordinates).toEqual(target);
    expect(hero.heroSteps).toBe(1);
  });

  it('rejects with HERO_NOT_FOUND for an unknown hero', () => {
    const map = buildMovementMap();
    const ctx = createContext();
    const target = { columnIndex: 1, rowIndex: 0 };

    const command: HexEngineCommand = {
      type: 'MOVE_HERO',
      payload: { heroId: 'ghost', target },
    };

    const result = applyCommand(toState(map), command, ctx);

    expect(result.events).toEqual([
      {
        type: 'HERO_MOVE_REJECTED',
        payload: { heroId: 'ghost', target, reason: 'HERO_NOT_FOUND' },
      },
    ]);
  });

  it('rejects with TILE_OCCUPIED when another hero already stands on the target tile', () => {
    const map = buildMovementMap();
    const hero = buildHero();
    const other = buildHero({ id: 'hero-2', coordinates: { columnIndex: 1, rowIndex: 0 } });
    const ctx = createContext();
    const target = { columnIndex: 1, rowIndex: 0 };

    const command: HexEngineCommand = {
      type: 'MOVE_HERO',
      payload: { heroId: hero.id, target },
    };

    const result = applyCommand(toState(map, { [hero.id]: hero, [other.id]: other }), command, ctx);

    expect(result.events).toEqual([
      { type: 'HERO_MOVE_REJECTED', payload: { heroId: hero.id, target, reason: 'TILE_OCCUPIED' } },
    ]);
    expect(hero.coordinates).toEqual({ columnIndex: 0, rowIndex: 0 });
  });

  it('rejects with UNREACHABLE when the target is beyond the hero move range', () => {
    const map = buildMovementMap();
    const hero = buildHero();
    const ctx = createContext();
    const target = { columnIndex: 2, rowIndex: 2 };

    const command: HexEngineCommand = {
      type: 'MOVE_HERO',
      payload: { heroId: hero.id, target },
    };

    const result = applyCommand(toState(map, { [hero.id]: hero }), command, ctx);

    expect(result.events).toEqual([
      { type: 'HERO_MOVE_REJECTED', payload: { heroId: hero.id, target, reason: 'UNREACHABLE' } },
    ]);
    expect(hero.coordinates).toEqual({ columnIndex: 0, rowIndex: 0 });
  });

  it('throws on an invalid command payload', () => {
    const map = buildMovementMap();
    const ctx = createContext();
    const command = {
      type: 'MOVE_HERO',
      payload: { heroId: 'hero-1' },
    } as unknown as HexEngineCommand;

    expect(() => applyCommand(toState(map), command, ctx)).toThrow();
  });
});
