import { heroCellOf } from './hero-presence';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { emptyInventoryState } from '../inventory/inventory-state';
import { LOCATION_KEYS, isSurfaceLocation, type LocationKey } from '../registry/location-key';
import { NO_GEAR } from './hero-sight-test-setup';
import { coordinateKey } from '../utils/hex-utils';
import { type ServerWorld } from './server-world';
import { travelWorld, type TravelOutcome, type TravelRun } from './travel';
import { HERO, SEED } from './delve-world-test-setup';
import { testGame } from './game-boards-test-setup';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';

type Arrived = Extract<TravelOutcome, { ok: true }>;

function landing(out: Arrived): string {
  const at = heroCellOf(out.destination)!;
  return `${out.destination.locationKey}@${coordinateKey(at)}`;
}

function runIn(world: ServerWorld, stored: Partial<Record<LocationKey, ServerWorld>> = {}) {
  const run: TravelRun = {
    world,
    progress: emptyProgressState(HERO),
    inventory: emptyInventoryState(HERO),
    heroId: HERO,
    now: 1_000,
    loadStored: (key) => stored[key] ?? null,
    loadById: () => null,
    create: (key) => createServerWorld(key, `fresh-${key}`, SEED, HERO, NO_GEAR, testGame()),
    game: testGame(),
  };
  return run;
}

describe('REQ-TR-01 board edge exits', () => {
  it('REQ-TR-01 every board edge exit crosses to its atlas neighbour', () => {
    const crossed: Record<string, string> = {};
    for (const key of LOCATION_KEYS.filter(isSurfaceLocation)) {
      const world = createServerWorld(key, `${key}-1`, SEED, HERO, NO_GEAR, testGame());
      const exits = world.map.cells.filter((tile) => tile.mapConnector);
      for (const exit of exits) {
        teleportHero(world, { ...exit.coordinates });
        const out = travelWorld(runIn(world), { kind: 'exit' });
        crossed[`${key}@${coordinateKey(exit.coordinates)}`] = out.ok ? landing(out) : out.code;
      }
    }
    expect(crossed).toMatchInlineSnapshot(`
      {
        "silesia-east@0:7": "silesia@16:7",
        "silesia-east@0:8": "silesia@16:8",
        "silesia-east@0:9": "silesia@16:9",
        "silesia-north@8:16": "silesia@8:1",
        "silesia-south@8:0": "silesia@8:15",
        "silesia-west@17:7": "silesia@1:7",
        "silesia-west@17:8": "silesia@1:8",
        "silesia-west@17:9": "silesia@1:9",
        "silesia@0:7": "silesia-west@16:7",
        "silesia@0:8": "silesia-west@16:8",
        "silesia@0:9": "silesia-west@16:9",
        "silesia@17:7": "silesia-east@1:7",
        "silesia@17:8": "silesia-east@1:8",
        "silesia@17:9": "silesia-east@1:9",
        "silesia@8:0": "silesia-north@8:15",
        "silesia@8:16": "silesia-south@8:1",
      }
    `);
  });
});
