import { describe, expect, it, vi } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { emptyProgressState } from '../aggregates/progress-state';
import { CAVE_MODEL } from '../content/boards/models/cave';
import { DELVE_PROFILES } from '../content/delves';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState } from '../inventory/inventory-state';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { LocationKey } from '../registry/location-key';
import { getHexNeighbors } from '../utils/hex-utils';
import {
  createServerWorld,
  deserializeWorld,
  serializeWorld,
  worldDropContext,
  type ServerWorld,
} from './server-world';
import { travelWorld, type TravelRun } from './travel';

const HERO = 'hero-1';
const SEED = 'seed';
const NOW = 1_000;

function runOf(world: ServerWorld, stored: ServerWorld | null = null) {
  const create = vi.fn((key: LocationKey, entranceProfileId?: string) =>
    createServerWorld(key, 'fresh', SEED, HERO, entranceProfileId),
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
  };
  return { run, create };
}

function profileIdOn(tile: HexTileModel): string | undefined {
  return tile.hexobject?.groupType === EHexobjectGroup.CONSTRUCTION
    ? tile.hexobject.construction.delveProfileId
    : undefined;
}

function entranceOf(world: ServerWorld, profileId: string): HexTileModel {
  return world.map.tiles.find((tile) => profileIdOn(tile) === profileId)!;
}

function besideEntrance(profileId: string): { world: ServerWorld; gate: HexTileModel } {
  const world = createServerWorld('silesia', 'silesia-1', SEED, HERO);
  const gate = entranceOf(world, profileId);
  gate.isRevealed = true;
  world.heroCoordinates = { ...getHexNeighbors(gate.coordinates)[0] };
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
      expect(create).toHaveBeenCalledWith('cave', id);
      expect(paramsOf(outcome.destination)).toEqual({ tier });
      expect(worldDropContext(outcome.destination).mapTier).toBe(tier);
    },
  );

  it('REQ-DELVE-002 the tier and its drop context survive a save', () => {
    const saved = serializeWorld(
      createServerWorld('cave', 'cave-1', SEED, HERO, 'silesia-cave-south'),
    );
    const loaded = deserializeWorld(JSON.parse(JSON.stringify(saved)), NOW);
    expect(paramsOf(loaded)).toEqual({ tier: 3 });
    expect(worldDropContext(loaded).mapTier).toBe(3);
  });

  it('REQ-DELVE-002 a cave built before an entrance is chosen takes the shared profile of tier 1', () => {
    const cave = createServerWorld('cave', 'cave-1', SEED, HERO);
    expect(paramsOf(cave)).toEqual({ tier: 1 });
    expect(worldDropContext(cave).mapTier).toBe(1);
  });

  it('REQ-DELVE-002 a location that is no delve gets no params', () => {
    const world = createServerWorld('silesia', 'silesia-1', SEED, HERO, 'silesia-cave-south');
    expect(world.descriptor?.kind).toBe('STATIC');
  });

  it('the cave board does not depend on the tier yet: same seed, same map', () => {
    const plain = runBoardPipeline(CAVE_MODEL, { seed: 'same' }).map.toJSON();
    for (const { tier } of DELVE_PROFILES) {
      const built = runBoardPipeline(CAVE_MODEL, { seed: 'same', params: { tier } });
      expect(built.map.toJSON()).toEqual(plain);
    }
  });

  it('all three entrances lead to the one stored cave until D2', () => {
    for (const { id } of DELVE_PROFILES) {
      const { world, gate } = besideEntrance(id);
      const { run, create } = runOf(world, createServerWorld('cave', 'cave-1', SEED, HERO));
      const outcome = travelWorld(run, { kind: 'gate', coordinates: gate.coordinates });
      if (!outcome.ok) throw new Error(outcome.code);
      expect(outcome.destination.mapId).toBe('cave-1');
      expect(create).not.toHaveBeenCalled();
    }
  });
});

describe('the profile on the entrance object', () => {
  it('survives a save of the map', () => {
    const saved = serializeWorld(createServerWorld('silesia', 'silesia-1', SEED, HERO));
    const loaded = deserializeWorld(JSON.parse(JSON.stringify(saved)), NOW);
    const ids = loaded.map.tiles.map(profileIdOn).filter((id) => id !== undefined);
    expect(ids.sort()).toEqual(DELVE_PROFILES.map(({ id }) => id).sort());
  });

  it('an entrance of an older save without a profile still opens the cave with the shared profile', () => {
    const { world, gate } = besideEntrance('silesia-cave-south');
    gate.hexobject = HexObjectFactory.create('cave-entrance', gate.coordinates);
    const outcome = travelWorld(runOf(world).run, { kind: 'gate', coordinates: gate.coordinates });
    if (!outcome.ok) throw new Error(outcome.code);
    expect(paramsOf(outcome.destination)).toEqual({ tier: 1 });
  });
});
