import { describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { emptyInventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { emptyProgressState } from '@hexoflat/engine/aggregates/progress-state';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { actWorld, stepWorld, type WorldRun } from '@hexoflat/engine/world/world-commands';
import {
  deserializeWorld,
  serializeWorld,
  type ServerWorld,
} from '@hexoflat/engine/world/server-world';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { TileDiff } from '@hexoflat/engine/world/tile-diff';
import { NO_GEAR } from '@hexoflat/engine/map/hero-fog-test-setup';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import type { WorldCommandResult } from '@/services/inventory/inventory-sync';
import { applyWorldResult, type ReplayDeps } from './served-world';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';

const HERO = 'hero-1';

function run(world: ServerWorld): WorldRun {
  return {
    world,
    progress: emptyProgressState(HERO),
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now: 1_000,
  };
}

function freeNeighbour(world: ServerWorld): IHexCoordinates {
  const free = getHexNeighbors(world.heroCoordinates!).find((at) => {
    const tile = world.map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(at));
    return !!tile && tile.isRevealed && !tile.tokenId && tile.terrain === 'ground';
  });
  if (!free) throw new Error('no free neighbour');
  return free;
}

function copyOf(world: ServerWorld): ServerWorld {
  return deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(world))), 0, testGame());
}

function resultOf(tileDiffs: TileDiff[]): WorldCommandResult {
  return {
    ok: true,
    tileDiffs,
    events: [],
    effects: [],
    engagement: null,
    steps: [],
    serverNowMs: null,
  };
}

function deps(map: HexMapModel): ReplayDeps {
  return {
    tool: {
      activeTool: null,
      lockTool: vi.fn(),
      unlockTool: vi.fn(),
      consumeDurability: vi.fn(() => true),
      stopTool: vi.fn(),
      clearResolvedActions: vi.fn(),
      addTreeCut: vi.fn(),
      collectStones: vi.fn(),
    },
    gathering: { add: vi.fn() },
    events: { push: vi.fn() },
    hero: { hero: { name: 'Test' } },
    tileAt: (at) =>
      map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(at)) ?? null,
  };
}

function chestScene() {
  const world = createServerWorld(
    'camping',
    'map-client',
    'client-seed',
    HERO,
    NO_GEAR,
    testGame(),
  );
  const chest = freeNeighbour(world);
  const tile = world.map.tiles.find((t) => coordinateKey(t.coordinates) === coordinateKey(chest))!;
  putTestToken(
    world.map,
    tile,
    HexObjectFactory.create(fixtureTokenId(HEXOBJECT_KEYS.CHEST, chest), HEXOBJECT_KEYS.CHEST),
  );
  const copy = copyOf(world);
  const outcome = actWorld(run(world), {
    heroId: HERO,
    coordinates: chest,
    actionType: EHexActionType.OPEN,
    toolKey: HEXOBJECT_KEYS.HAND,
    now: 1_000,
  });
  if (!outcome.ok) throw new Error(outcome.code);
  return { server: outcome.world.map, copy: copy.map, diffs: outcome.tileDiffs };
}

function stepScene() {
  const world = createServerWorld('silesia', 'map-step', 'step-seed', HERO, NO_GEAR, testGame());
  const copy = copyOf(world);
  const outcome = stepWorld(run(world), freeNeighbour(world));
  if (!outcome.ok) throw new Error(outcome.code);
  return { server: outcome.world.map, copy: copy.map, diffs: outcome.tileDiffs };
}

const SCENES = { chest: chestScene, step: stepScene };
const NAMES = Object.keys(SCENES) as (keyof typeof SCENES)[];

describe('TILE-DIFF web characterization: applyWorldResult on the client board', () => {
  it.each(NAMES)('TILE-DIFF web %s: the client board equals the server board', (name) => {
    const { server, copy, diffs } = SCENES[name]();
    const changed = applyWorldResult(copy, resultOf(diffs), deps(copy));
    expect(changed).toEqual(diffs.map(({ coordinates }) => coordinates));
    expect(copy.toJSON()).toEqual(server.toJSON());
  });

  it.each(NAMES)(
    'TILE-DIFF web %s: a reactive board as Pinia holds it gets the same toJSON',
    (name) => {
      const { server, copy, diffs } = SCENES[name]();
      const held = reactive(copy) as unknown as HexMapModel;
      applyWorldResult(held, resultOf(diffs), deps(held));
      applyWorldResult(held, resultOf(diffs), deps(held));
      expect(held.toJSON()).toEqual(server.toJSON());
    },
  );
});
