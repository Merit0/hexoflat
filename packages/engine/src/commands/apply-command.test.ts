import { describe, expect, it } from 'vitest';
import { HexMapBuilder } from '../map/builders/hex-map-builder';
import type HexMapModel from '../map/models/hex-map-model';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { EHexActionType } from '../enums/hex-action-type';
import { applyCommand } from './apply-command';
import { buildHero, createContext, toState } from './command-test-context';
import type { HexEngineCommand } from './hex-engine-commands';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testGame } from '../world/game-boards-test-setup';
import { tokenOn } from '../world/token-commands';

function buildMap(): HexMapModel {
  return new HexMapBuilder(testGame()).name('test').width(2).height(1).build();
}

function buildMovementMap(): HexMapModel {
  const map = new HexMapBuilder(testGame()).name('movement-test').width(3).height(3).build();
  for (const tile of map.tiles) tile.isRevealed = true;
  return map;
}

describe('applyCommand: START_HEX_ACTION', () => {
  it('starts a valid action and emits HEX_ACTION_STARTED', () => {
    const map = buildMap();
    const tile = map.tiles[0];
    putTestToken(
      map,
      tile,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.TREE, tile.coordinates),
        HEXOBJECT_KEYS.TREE,
      ),
    );
    const ctx = createContext();

    const command: HexEngineCommand = {
      type: 'START_HEX_ACTION',
      payload: {
        heroId: 'hero-1',
        coordinates: tile.coordinates,
        actionType: EHexActionType.CUT,
        toolKey: HEXOBJECT_KEYS.AXE,
        now: 0,
      },
    };

    const result = applyCommand(toState(map), command, ctx);

    expect(result.events).toEqual([
      {
        type: 'HEX_ACTION_STARTED',
        payload: { coordinates: tile.coordinates, actionType: EHexActionType.CUT, endsAt: 5000 },
      },
    ]);
    expect(tile.pendingAction).toMatchObject({ type: EHexActionType.CUT, endsAt: 5000 });
    expect(ctx.heroToolStore.lockTool).toHaveBeenCalledWith(tile, 5000);
  });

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

  it('rejects when the wrong tool is used', () => {
    const map = buildMap();
    const tile = map.tiles[0];
    putTestToken(
      map,
      tile,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.TREE, tile.coordinates),
        HEXOBJECT_KEYS.TREE,
      ),
    );
    const ctx = createContext();

    const command: HexEngineCommand = {
      type: 'START_HEX_ACTION',
      payload: {
        heroId: 'hero-1',
        coordinates: tile.coordinates,
        actionType: EHexActionType.CUT,
        toolKey: HEXOBJECT_KEYS.HAND,
        now: 0,
      },
    };

    const result = applyCommand(toState(map), command, ctx);

    expect(result.events).toEqual([
      {
        type: 'HEX_ACTION_START_REJECTED',
        payload: {
          coordinates: tile.coordinates,
          actionType: EHexActionType.CUT,
          message: `Need a tool: ${HEXOBJECT_KEYS.AXE}`,
        },
      },
    ]);
    expect(tile.pendingAction).toBeNull();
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

describe('applyCommand: FINISH_PENDING_ACTIONS', () => {
  it('finishes a due action and emits changed:true', () => {
    const map = buildMap();
    const tile = map.tiles[0];
    putTestToken(
      map,
      tile,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.TREE, tile.coordinates),
        HEXOBJECT_KEYS.TREE,
      ),
    );
    tile.pendingAction = {
      type: EHexActionType.CUT,
      startedAt: 0,
      endsAt: 5000,
      hexobjectKey: HEXOBJECT_KEYS.TREE,
      cancelled: false,
    };
    const ctx = createContext({
      heroToolStore: { ...createContext().heroToolStore, isLocked: true },
    });

    const command: HexEngineCommand = { type: 'FINISH_PENDING_ACTIONS', payload: { now: 5000 } };

    const result = applyCommand(toState(map), command, ctx);

    expect(result.events).toEqual([
      { type: 'HEX_ACTIONS_FINISHED', payload: { changed: true } },
      {
        type: 'RESOURCE_GATHERED',
        payload: { action: 'CUT', hexobjectKey: HEXOBJECT_KEYS.TREE, amount: 1 },
      },
    ]);
    expect(tile.pendingAction).toBeNull();
    expect(tokenOn(map, tile)).toBeNull();
    expect(ctx.gathering.add).toHaveBeenCalledWith(HEXOBJECT_KEYS.TREE, 1);
    expect(ctx.heroToolStore.unlockTool).toHaveBeenCalled();
  });

  it('is a no-op when nothing is pending', () => {
    const map = buildMap();
    const ctx = createContext();

    const command: HexEngineCommand = { type: 'FINISH_PENDING_ACTIONS', payload: { now: 0 } };

    const result = applyCommand(toState(map), command, ctx);

    expect(result.events).toEqual([{ type: 'HEX_ACTIONS_FINISHED', payload: { changed: false } }]);
  });

  it('throws on an invalid command payload', () => {
    const map = buildMap();
    const ctx = createContext();
    const command = {
      type: 'FINISH_PENDING_ACTIONS',
      payload: { now: 'not-a-number' },
    } as unknown as HexEngineCommand;

    expect(() => applyCommand(toState(map), command, ctx)).toThrow();
  });
});

describe('applyCommand: WORLD_TICK', () => {
  it('finishes due actions and spawns resources, emits changed:true', () => {
    const map = buildMap();
    const [tileA, tileB] = map.tiles;

    putTestToken(
      map,
      tileA,
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.TREE, tileA.coordinates),
        HEXOBJECT_KEYS.TREE,
      ),
    );
    tileA.pendingAction = {
      type: EHexActionType.CUT,
      startedAt: 0,
      endsAt: 1000,
      hexobjectKey: HEXOBJECT_KEYS.TREE,
      cancelled: false,
    };

    tileB.resourceSpawner = {
      proto: { hexobjectKey: HEXOBJECT_KEYS.ROCK },
      regrowMs: 60_000,
      nextSpawnAt: 1000,
      enabled: true,
    };

    const ctx = createContext();
    const command: HexEngineCommand = { type: 'WORLD_TICK', payload: { now: 1000 } };

    const result = applyCommand(toState(map), command, ctx);

    expect(result.events).toEqual([
      { type: 'WORLD_TICKED', payload: { changed: true } },
      {
        type: 'RESOURCE_GATHERED',
        payload: { action: 'CUT', hexobjectKey: HEXOBJECT_KEYS.TREE, amount: 1 },
      },
    ]);
    expect(tileA.pendingAction).toBeNull();
    expect(tokenOn(map, tileB)?.hexobjectKey).toBe(HEXOBJECT_KEYS.ROCK);
    expect(tileB.resourceSpawner?.nextSpawnAt).toBeNull();
  });

  it('is a no-op when nothing is due', () => {
    const map = buildMap();
    const ctx = createContext();

    const command: HexEngineCommand = { type: 'WORLD_TICK', payload: { now: 0 } };

    const result = applyCommand(toState(map), command, ctx);

    expect(result.events).toEqual([{ type: 'WORLD_TICKED', payload: { changed: false } }]);
  });

  it('throws on an invalid command payload', () => {
    const map = buildMap();
    const ctx = createContext();
    const command = {
      type: 'WORLD_TICK',
      payload: { now: 'not-a-number' },
    } as unknown as HexEngineCommand;

    expect(() => applyCommand(toState(map), command, ctx)).toThrow();
  });
});

describe('applyCommand: ADD_RESOURCE_SPAWNER', () => {
  it('adds a spawner to the tile and emits RESOURCE_SPAWNER_ADDED', () => {
    const map = buildMap();
    const tile = map.tiles[0];
    const ctx = createContext();

    const command: HexEngineCommand = {
      type: 'ADD_RESOURCE_SPAWNER',
      payload: {
        heroId: 'hero-1',
        coordinates: tile.coordinates,
        hexobject: { hexobjectKey: HEXOBJECT_KEYS.TREE, overrides: { regrowMs: 30_000 } },
      },
    };

    const result = applyCommand(toState(map), command, ctx);

    expect(result.events).toEqual([
      { type: 'RESOURCE_SPAWNER_ADDED', payload: { coordinates: tile.coordinates } },
    ]);
    expect(tile.resourceSpawner).toMatchObject({
      proto: { hexobjectKey: HEXOBJECT_KEYS.TREE, overrides: { regrowMs: 30_000 } },
      regrowMs: 30_000,
      nextSpawnAt: null,
      enabled: true,
    });
  });

  it('rejects when there is no tile at the given coordinates', () => {
    const map = buildMap();
    const ctx = createContext();
    const coordinates = { columnIndex: 99, rowIndex: 99 };

    const command: HexEngineCommand = {
      type: 'ADD_RESOURCE_SPAWNER',
      payload: { heroId: 'hero-1', coordinates, hexobject: { hexobjectKey: HEXOBJECT_KEYS.TREE } },
    };

    const result = applyCommand(toState(map), command, ctx);

    expect(result.events).toEqual([
      {
        type: 'RESOURCE_SPAWNER_REJECTED',
        payload: { coordinates, message: 'No tile at coordinates.' },
      },
    ]);
  });

  it('throws on an invalid command payload', () => {
    const map = buildMap();
    const ctx = createContext();
    const command = {
      type: 'ADD_RESOURCE_SPAWNER',
      payload: { coordinates: { columnIndex: 0, rowIndex: 0 } },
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
