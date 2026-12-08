import { describe, expect, it, vi } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { emptyProgressState } from '../aggregates/progress-state';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import { CAVE_MODEL } from '../content/boards/models/cave';
import { DELVE_PROFILES } from '../content/delves';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState } from '../inventory/inventory-state';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { LocationKey } from '../registry/location-key';
import { getHexNeighbors } from '../utils/hex-utils';
import {
  deserializeWorld,
  serializeWorld,
  worldDropContext,
  type ServerWorld,
} from './server-world';
import { createServerWorld } from './open-board';
import { travelWorld, type TravelRun } from './travel';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { fixtureTokenId } from '../boards/token-ids-test-setup';
import { putTestToken, testGame } from './game-boards-test-setup';
import { tokenOn } from './token-commands';
import type HexMapModel from '../map/models/hex-map-model';
import { teleportHero } from './hero-presence-test-setup';

const HERO = 'hero-1';
const SEED = 'seed';
const NOW = 1_000;

function runOf(world: ServerWorld, stored: ServerWorld | null = null) {
  const create = vi.fn((key: LocationKey) =>
    createServerWorld(key, 'fresh', SEED, HERO, NO_GEAR, testGame()),
  );
  const run: TravelRun = {
    world,
    progress: emptyProgressState(HERO),
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now: NOW,
    loadStored: (key) => (stored?.locationKey === key ? stored : null),
    loadById: () => null,
    create,
    game: testGame(),
  };
  return { run, create };
}

function profileIdOn(map: HexMapModel, tile: HexTileModel): string | undefined {
  const hexobject = tokenOn(map, tile);
  return hexobject?.groupType === EHexobjectGroup.CONSTRUCTION
    ? hexobject.construction.delveProfileId
    : undefined;
}

function entranceOf(world: ServerWorld, profileId: string): HexTileModel {
  return world.map.tiles.find((tile) => profileIdOn(world.map, tile) === profileId)!;
}

function surfaceOf(profileId: string): LocationKey {
  return drawnDelveEntrances().find((spot) => spot.profileId === profileId)!
    .locationKey as LocationKey;
}

function besideEntrance(profileId: string): { world: ServerWorld; gate: HexTileModel } {
  const location = surfaceOf(profileId);
  const world = createServerWorld(location, `${location}-1`, SEED, HERO, NO_GEAR, testGame());
  const gate = entranceOf(world, profileId);
  gate.isRevealed = true;
  teleportHero(world, { ...getHexNeighbors(gate.coordinates)[0] });
  return { world, gate };
}

function paramsOf(world: ServerWorld): unknown {
  return world.descriptor?.kind === 'RECIPE' ? world.descriptor.params : null;
}

describe('the tier of an entrance (REQ-DELVE-002)', () => {
  it.each(DELVE_PROFILES.map(({ id, tier }) => [id, tier] as const))(
    'REQ-DELVE-002 a cave created through %s runs the board pipeline with tier %i',
    (id, tier) => {
      const { world, gate } = besideEntrance(id);
      const { run, create } = runOf(world);
      const outcome = travelWorld(run, { kind: 'gate', coordinates: gate.coordinates });
      if (!outcome.ok) throw new Error(outcome.code);
      expect(create).not.toHaveBeenCalled();
      expect(paramsOf(outcome.destination)).toEqual({ tier });
      expect(worldDropContext(outcome.destination).mapTier).toBe(tier);
    },
  );

  it('REQ-DELVE-002 the tier and its drop context survive a save', () => {
    const { world, gate } = besideEntrance('silesia-cave-south');
    const outcome = travelWorld(runOf(world).run, { kind: 'gate', coordinates: gate.coordinates });
    if (!outcome.ok) throw new Error(outcome.code);
    const saved = JSON.parse(JSON.stringify(serializeWorld(outcome.destination))) as unknown;
    const loaded = deserializeWorld(saved, NOW, testGame());
    expect(paramsOf(loaded)).toEqual({ tier: 3 });
    expect(worldDropContext(loaded).mapTier).toBe(3);
  });

  it('the cave board does not depend on the tier yet: same seed, same map', () => {
    const plain = runBoardPipeline(CAVE_MODEL, {
      boardId: CAVE_MODEL.id,
      seed: 'same',
      game: testGame(),
    }).map.toJSON();
    for (const { tier } of DELVE_PROFILES) {
      const built = runBoardPipeline(CAVE_MODEL, {
        boardId: CAVE_MODEL.id,
        seed: 'same',
        params: { tier },
        game: testGame(),
      });
      expect(built.map.toJSON()).toEqual(plain);
    }
  });
});

describe('the profile on the entrance object', () => {
  it('survives a save of the map', () => {
    const ids = DELVE_PROFILES.flatMap(({ id }) => {
      const location = surfaceOf(id);
      const saved = serializeWorld(
        createServerWorld(location, `${location}-1`, SEED, HERO, NO_GEAR, testGame()),
      );
      const loaded = deserializeWorld(JSON.parse(JSON.stringify(saved)), NOW, testGame());
      return loaded.map.tiles
        .map((tile) => profileIdOn(loaded.map, tile))
        .filter((found) => found === id);
    });
    expect(ids.sort()).toEqual(DELVE_PROFILES.map(({ id }) => id).sort());
  });

  it('an entrance without a profile leads nowhere: nothing is charged and no cave is built', () => {
    const { world, gate } = besideEntrance('silesia-cave-south');
    putTestToken(
      world.map,
      gate,
      HexObjectFactory.create(fixtureTokenId('cave-entrance', gate.coordinates), 'cave-entrance'),
    );
    const { run, create } = runOf(world);
    const before = structuredClone(run.progress);
    expect(travelWorld(run, { kind: 'gate', coordinates: gate.coordinates })).toMatchObject({
      ok: false,
      code: 'NOT_A_DELVE',
    });
    expect(run.progress).toEqual(before);
    expect(create).not.toHaveBeenCalled();
  });
});
