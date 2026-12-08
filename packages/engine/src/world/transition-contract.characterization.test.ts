import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { emptyInventoryState } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { LOCATION_KEYS, isSurfaceLocation, type LocationKey } from '../registry/location-key';
import { STATIC_DRAWINGS } from '../content/boards';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { coordinateKey } from '../utils/hex-utils';
import { type ServerWorld } from './server-world';
import { createServerWorld } from './open-board';
import { travelWorld, type TravelOutcome, type TravelRun } from './travel';
import {
  HERO,
  SEED,
  bossVictory,
  inside,
  rich,
  standBeside,
  through,
} from './delve-world-test-setup';
import { testGame } from './game-boards-test-setup';
import { teleportHero } from './hero-presence-test-setup';

const {
  CAMPING_ENTRANCE,
  CAVE_ENTRANCE,
  CAVE_EXIT,
  DELVE_DESCENT,
  DELVE_EXIT_PORTAL,
  HOMELAND_GATE,
} = HEXOBJECT_KEYS;

type Arrived = Extract<TravelOutcome, { ok: true }>;

function landing(out: Arrived): string {
  const at = out.destination.heroCoordinates!;
  return `${out.destination.locationKey}@${at.columnIndex},${at.rowIndex}`;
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

function gate(from: LocationKey, key: THexobjectKey): Arrived {
  const world = createServerWorld(from, `${from}-1`, SEED, HERO, NO_GEAR, testGame());
  const at = standBeside(world, key);
  const out = travelWorld(runIn(world), { kind: 'gate', coordinates: at });
  if (!out.ok) throw new Error(out.code);
  return out;
}

describe('REQ-TR-01 every token transition reaches the same board and arrival cell', () => {
  it('REQ-TR-01 gates between static boards', () => {
    expect({
      'camping>homeland-gate': landing(gate('camping', HOMELAND_GATE)),
      'silesia>camping-entrance': landing(gate('silesia', CAMPING_ENTRANCE)),
    }).toMatchInlineSnapshot(`
      {
        "camping>homeland-gate": "silesia@8,5",
        "silesia>camping-entrance": "camping@7,5",
      }
    `);
  });

  it('REQ-TR-01 drawn delve entrances open the first level of their profile', () => {
    const landed = Object.fromEntries(
      STATIC_DRAWINGS.filter(({ id }) => isSurfaceLocation(id as LocationKey))
        .filter(({ legend }) =>
          Object.values(legend).some(({ hexobjectKey }) => hexobjectKey === CAVE_ENTRANCE),
        )
        .map(({ id }) => {
          const out = gate(id as LocationKey, CAVE_ENTRANCE);
          const record = Object.values(out.progress.delves!.records)[0];
          return [`${id}>cave-entrance`, `${record.profileId} ${landing(out)}`];
        }),
    );
    expect(landed).toMatchInlineSnapshot(`
      {
        "silesia-north>cave-entrance": "silesia-cave-west cave@15,9",
        "silesia-south>cave-entrance": "silesia-cave-south cave@2,10",
        "silesia>cave-entrance": "silesia-cave-north cave@16,7",
      }
    `);
  });

  it('REQ-TR-01 the ways down and up inside a visit, and out of it', () => {
    const table = inside('silesia-cave-south');
    const first = table.run.world.heroCoordinates!;
    const down = through(table, rich(table.run), DELVE_DESCENT);
    const up = through(table, rich(down.run), CAVE_EXIT);
    const again = through(table, rich(up.run), DELVE_DESCENT);
    const back = through(table, rich(again.run), CAVE_EXIT);
    const out = through(table, rich(back.run), CAVE_EXIT);
    expect({
      entered: `${table.run.world.locationKey}@${first.columnIndex},${first.rowIndex}`,
      'delve-descent fresh': landing(down.out),
      'cave-exit ascend': landing(up.out),
      'delve-descent built': landing(again.out),
      'cave-exit ascend again': landing(back.out),
      'cave-exit leave': landing(out.out),
      'entrance hex': coordinateKey(table.gate.coordinates),
    }).toMatchInlineSnapshot(`
      {
        "cave-exit ascend": "cave@1,5",
        "cave-exit ascend again": "cave@1,5",
        "cave-exit leave": "silesia@9,2",
        "delve-descent built": "cave@2,3",
        "delve-descent fresh": "cave@2,3",
        "entered": "cave@1,5",
        "entrance hex": "8:3",
      }
    `);
  });

  it('REQ-TR-01 the boss exit portal returns beside the entrance', () => {
    const { table, run } = bossVictory();
    const out = through(table, run, DELVE_EXIT_PORTAL).out;
    expect({
      portal: landing(out),
      'entrance hex': coordinateKey(table.gate.coordinates),
    }).toMatchInlineSnapshot(`
      {
        "entrance hex": "8:3",
        "portal": "silesia@9,2",
      }
    `);
  });

  it('REQ-TR-01 the way up of a level that belongs to no visit leads to Silesia', () => {
    const cave = createServerWorld('cave', 'cave-1', SEED, HERO, NO_GEAR, testGame());
    const at = standBeside(cave, CAVE_EXIT);
    const silesia = createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame());
    const out = travelWorld(runIn(cave, { silesia }), { kind: 'gate', coordinates: at });
    if (!out.ok) throw new Error(out.code);
    expect(landing(out)).toMatchInlineSnapshot(`"silesia@11,3"`);
  });

  it('REQ-TR-01 every board edge exit crosses to its atlas neighbour', () => {
    const crossed: Record<string, string> = {};
    for (const key of LOCATION_KEYS.filter(isSurfaceLocation)) {
      const world = createServerWorld(key, `${key}-1`, SEED, HERO, NO_GEAR, testGame());
      const exits = world.map.tiles.filter((tile) => tile.exit);
      for (const exit of exits) {
        teleportHero(world, { ...exit.coordinates });
        const out = travelWorld(runIn(world), { kind: 'exit' });
        crossed[`${key}@${coordinateKey(exit.coordinates)}`] = out.ok ? landing(out) : out.code;
      }
    }
    expect(crossed).toMatchInlineSnapshot(`
      {
        "silesia-east@0:7": "silesia@16,7",
        "silesia-east@0:8": "silesia@16,8",
        "silesia-east@0:9": "silesia@16,9",
        "silesia-north@8:16": "silesia@8,1",
        "silesia-south@8:0": "silesia@8,15",
        "silesia-west@17:7": "silesia@1,7",
        "silesia-west@17:8": "silesia@1,8",
        "silesia-west@17:9": "silesia@1,9",
        "silesia@0:7": "silesia-west@16,7",
        "silesia@0:8": "silesia-west@16,8",
        "silesia@0:9": "silesia-west@16,9",
        "silesia@17:7": "silesia-east@1,7",
        "silesia@17:8": "silesia-east@1,8",
        "silesia@17:9": "silesia-east@1,9",
        "silesia@8:0": "silesia-north@8,15",
        "silesia@8:16": "silesia-south@8,1",
      }
    `);
  });
});
