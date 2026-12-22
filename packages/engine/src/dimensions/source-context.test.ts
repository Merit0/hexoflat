import { describe, expect, it } from 'vitest';
import { ETokenType } from '../abstraction/hexobject-abstraction';
import { applyCommand } from '../commands/apply-command';
import { createContext, toState } from '../commands/command-test-context';
import { EHexActionType } from '../enums/hex-action-type';
import { HexObjectFactory } from '../factory/hex-object-factory';

import { cloneWorldField } from '../quests/cloned-field';
import { seekerFieldSchema } from '../quests/quest-state';
import { deserializeWorld, serializeWorld, worldDropContext } from '../world/server-world';
import { createServerWorld } from '../world/hero-presence-test-setup';
import { EDimension } from './dimensions';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { testBoard, putTestToken, testGame, testTokens } from '../world/game-boards-test-setup';
import { boardFromJson } from '../world/game-boards';

describe('captured dimension context', () => {
  it('preserves a world and cloned quest source through descriptor changes and reload', () => {
    const world = createServerWorld(
      'cave',
      'source-map',
      'source-seed',
      'hero',
      NO_GEAR,
      testGame(),
    );
    world.dropContext = { tokenType: ETokenType.GLOOM, mapTier: 3 };
    const field = cloneWorldField(world, world.heroCoordinates!);
    world.descriptor = null;
    const restored = deserializeWorld(
      JSON.parse(JSON.stringify(serializeWorld(world))),
      testGame(),
    );
    expect(worldDropContext(restored)).toEqual({ tokenType: 'gloom', mapTier: 3 });
    const savedField = seekerFieldSchema.parse(JSON.parse(JSON.stringify(field)));
    savedField.mapTier = 1;
    expect(savedField.dropContext!).toEqual({ tokenType: 'gloom', mapTier: 3 });
    expect(
      worldDropContext(
        createServerWorld('camping', 'camp', 'source-seed', 'hero', NO_GEAR, testGame()),
      ).tokenType,
    ).toBe('idol');
    expect(savedField.dropContext!.tokenType).toBe('gloom');
  });

  it('rejects a projection missing its captured source', () => {
    const saved = serializeWorld(
      createServerWorld('cave', 'old-map', 'source-seed', 'hero', NO_GEAR, testGame()),
    );
    expect(() => deserializeWorld({ ...saved, dropContext: undefined }, testGame())).toThrow();
  });

  it('finishes a saved mining action with its starting scope even if the current context changes', () => {
    const map = testBoard({ id: 'source-action', width: 2, height: 1 });
    const tile = map.cells[0];
    putTestToken(
      map,
      tile,
      HexObjectFactory.create(fixtureTokenId('rock', tile.coordinates), 'rock'),
    );
    const state = toState(map);
    state.tokenSource = {
      seed: 'source-secret',
      sourceId: 'cave-action',
      dropContext: { tokenType: ETokenType.GLOOM, mapTier: 2 },
    };
    const ctx = createContext();
    const started = applyCommand(
      state,
      {
        type: 'START_HEX_ACTION',
        payload: {
          heroId: 'hero',
          coordinates: tile.coordinates,
          actionType: EHexActionType.MINE,
          toolKey: 'pickaxe',
          now: 0,
        },
      },
      ctx,
    );
    expect(started.events[0].type).toBe('HEX_ACTION_STARTED');
    state.map = boardFromJson(structuredClone(map.toJSON()), map, { tokens: testTokens() });
    state.tokenSource.dropContext = { tokenType: ETokenType.IDOL, mapTier: 1 };
    const finished = applyCommand(
      state,
      { type: 'FINISH_PENDING_ACTIONS', payload: { now: 60_000 } },
      ctx,
    );
    expect(finished.events).toContainEqual({
      type: 'RESOURCE_GATHERED',
      payload: {
        action: 'MINE',
        hexobjectKey: 'rock',
        amount: 10,
        dimension: EDimension.UNDERWORLD,
      },
    });
  });
});
