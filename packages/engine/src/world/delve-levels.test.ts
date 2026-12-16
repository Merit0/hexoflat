import { describe, expect, it } from 'vitest';
import { DELVE_PROFILES, delveProfileOf } from '../content/delves';
import { DELVE_LEVEL_KINDS } from '../delves/delve-levels';
import { currentLevelOf, emptyDelves, enterDelveLevel, openDelve } from '../delves/delve-record';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { findSquad, placedSquads } from '../squads/squad-state';
import { coordinateKey, getHexNeighbors, hexDistance } from '../utils/hex-utils';
import { walledForBoardWalk } from '../content/squad-keys';
import { battleWorld } from './battle-world';
import { createDelveWorld } from './delve-world';
import {
  HERO,
  SEED,
  freeBeside,
  inside,
  place,
  rich,
  standBeside,
  through,
  travel,
  types,
} from './delve-world-test-setup';
import { respawnWorld } from './respawn-world';
import { worldDropContext, type ServerWorld } from './server-world';
import { travelWorld, type TravelRun } from './travel';
import { actWorld, stepWorld } from './world-commands';
import { EHexActionType } from '../enums/hex-action-type';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from './game-boards-test-setup';
import { tokenIdOn, tokenOn } from './token-commands';
import { teleportHero, withTestHeroBack } from './hero-presence-test-setup';

const SOUTH = 'silesia-cave-south';
const { DELVE_DESCENT, CAVE_EXIT } = HEXOBJECT_KEYS;

function bottom(profileId: string) {
  const table = inside(profileId);
  let run: TravelRun = table.run;
  const { length } = table.run.progress.delves!.records[table.gate.id].levels;
  const visited = [run.world.mapId];
  for (let index = 1; index < length; index += 1) {
    ({ run } = through(table, rich(run), DELVE_DESCENT));
    visited.push(run.world.mapId);
  }
  return { ...table, run, visited };
}

describe('REQ-DELVE-004 the way down', () => {
  it.skip('REQ-DELVE-004 costs the entry price, builds the next level and puts the hero beside its way up', () => {
    const table = inside(SOUTH);
    const will = table.run.progress.knowledge.current;
    const { out, run } = through(table, table.run, DELVE_DESCENT);
    expect(out.progress.knowledge.current).toBe(will - 2);
    expect(types(out)).toEqual(
      expect.arrayContaining(['DELVE_LEVEL_BUILT', 'DELVE_LEVEL_ENTERED', 'WORLD_TRAVELLED']),
    );
    expect(out.removed).toEqual([]);
    expect(run.world.locationKey).toBe('cave');
    expect(run.world.mapId).not.toBe(table.run.world.mapId);
    const up = run.world.map.tiles.find(
      (tile) => tokenOn(run.world.map, tile)?.hexobjectKey === CAVE_EXIT,
    )!;
    expect(hexDistance(run.world.heroCoordinates!, up.coordinates)).toBe(1);
    expect(out.progress.presence).toEqual({
      locationKey: 'cave',
      mapId: run.world.mapId,
      coordinates: run.world.heroCoordinates,
    });
    expect(table.create).not.toHaveBeenCalled();
  });

  it.skip('REQ-DELVE-004 a change of level is not a new trip', () => {
    const table = inside(SOUTH);
    const trips = table.run.progress.trips;
    const down = through(table, table.run, DELVE_DESCENT);
    expect(down.out.progress.trips).toBe(trips);
    expect(through(table, down.run, CAVE_EXIT).out.progress.trips).toBe(trips);
  });

  it.skip('REQ-DELVE-004 too little Will opens no level and charges nothing', () => {
    const table = inside(SOUTH);
    const gate = standBeside(table.run.world, DELVE_DESCENT);
    for (const will of [0, 1]) {
      table.run.progress.knowledge.current = will;
      const before = structuredClone(table.run.progress);
      const out = travelWorld(table.run, { kind: 'gate', coordinates: gate });
      expect(out.ok).toBe(false);
      expect(types(out)).not.toContain('DELVE_LEVEL_BUILT');
      expect(table.run.progress).toEqual(before);
    }
  });

  it.skip('REQ-DELVE-004 the remembered hex of each level wins on the way up and on the way down', () => {
    const table = inside(SOUTH);
    const down = through(table, table.run, DELVE_DESCENT);
    const above = { ...down.out.departed.heroCoordinates! };
    const up = through(table, down.run, CAVE_EXIT);
    expect(up.run.world.mapId).toBe(table.run.world.mapId);
    expect(up.run.world.heroCoordinates).toEqual(above);
    const below = { ...up.out.departed.heroCoordinates! };
    const again = through(table, up.run, DELVE_DESCENT);
    expect(again.run.world.mapId).toBe(down.run.world.mapId);
    expect(again.run.world.heroCoordinates).toEqual(below);
    expect(types(again.out)).not.toContain('DELVE_LEVEL_BUILT');
  });

  it.skip('REQ-DELVE-004 an entrance resumes on the level where the hero was', () => {
    const table = inside(SOUTH);
    const down = through(table, table.run, DELVE_DESCENT);
    const step = stepWorld(down.run, freeBeside(down.run.world).coordinates);
    if (!step.ok) throw new Error(step.code);
    table.save(step.world);
    const again = travel(
      {
        ...table.run,
        world: table.docs.get('silesia-1')!,
        progress: rich({ ...down.run, progress: step.progress }).progress,
      },
      table.gate.coordinates,
    );
    expect(again.destination.mapId).toBe(down.run.world.mapId);
    expect(again.destination.heroCoordinates).toEqual(step.world.heroCoordinates);
  });

  it.skip('REQ-DELVE-004 a descent outside a delve leads nowhere', () => {
    const table = inside(SOUTH);
    const surface = withTestHeroBack(table.docs.get('silesia-1')!);
    const spot = place(surface, DELVE_DESCENT);
    const run = { ...table.run, world: surface };
    expect(travelWorld(run, { kind: 'gate', coordinates: spot })).toMatchObject({
      ok: false,
      code: 'DIMENSION_RELATION_FORBIDDEN',
    });
  });
});

describe('REQ-DELVE-004 the end of a delve with several levels', () => {
  it.skip('REQ-DELVE-004 walking out through level 1 releases every built level', () => {
    const table = bottom(SOUTH);
    let { run } = table;
    for (let index = table.visited.length - 1; index > 0; index -= 1)
      ({ run } = through(table, run, CAVE_EXIT));
    expect(run.world.mapId).toBe(table.visited[0]);
    const { out } = through(table, run, CAVE_EXIT);
    expect(out.destination.locationKey).toBe('silesia');
    expect(hexDistance(out.destination.heroCoordinates!, table.gate.coordinates)).toBe(1);
    expect([...out.removed].sort()).toEqual([...table.visited].sort());
    expect(out.progress.delves?.records).toEqual({});
  });

  it.skip('REQ-DELVE-004 death on the deepest level releases every built level', () => {
    const { run, visited } = bottom(SOUTH);
    run.progress.health.current = 0;
    const dead = respawnWorld(run);
    if (!dead.ok) throw new Error(dead.code);
    expect([...dead.removed].sort()).toEqual([...visited].sort());
  });

  it.skip('REQ-DELVE-004 a level whose document is lost sends the hero beside the entrance', () => {
    const table = inside(SOUTH);
    const down = through(table, table.run, DELVE_DESCENT);
    table.docs.delete(table.run.world.mapId);
    const { out } = through(table, down.run, CAVE_EXIT);
    expect(out.destination.locationKey).toBe('silesia');
    expect(types(out)).toContain('DELVE_FREED');
    expect(hexDistance(out.destination.heroCoordinates!, table.gate.coordinates)).toBe(1);
  });
});

describe('REQ-DELVE-021 the retreat is free', () => {
  it.skip.each(DELVE_PROFILES.map(({ id }) => [id] as const))(
    'REQ-DELVE-021 %s: every way up and the way out cost 0 Will and work at 0 Will',
    (profileId) => {
      const table = bottom(profileId);
      let { run } = table;
      run.progress.knowledge.current = 0;
      for (let n = table.visited.length; n > 0; n -= 1) {
        const { out, run: next } = through(table, run, CAVE_EXIT);
        expect(out.progress.knowledge.current).toBe(0);
        expect(types(out)).not.toContain('WILL_SPENT');
        run = next;
      }
      expect(run.world.locationKey).toBe('silesia');
    },
  );

  function walkable(world: ServerWorld): Set<string> {
    return new Set(
      world.map.tiles
        .filter((tile) => {
          const hexobject = tokenOn(world.map, tile);
          return !hexobject || !walledForBoardWalk(hexobject.hexobjectKey);
        })
        .map(({ coordinates }) => coordinateKey(coordinates)),
    );
  }

  function reachedFrom(start: string, open: ReadonlySet<string>): Set<string> {
    const reached = new Set<string>();
    const queue = [start];
    while (queue.length) {
      const key = queue.pop()!;
      if (reached.has(key) || !open.has(key)) continue;
      reached.add(key);
      const [columnIndex, rowIndex] = key.split(':').map(Number);
      queue.push(...getHexNeighbors({ columnIndex, rowIndex }).map(coordinateKey));
    }
    return reached;
  }

  it.skip('REQ-DELVE-021 500 seeds: from every floor hex of every level a path of steps leads to the way up', () => {
    const kinds = new Set<string>();
    for (let n = 0; n < 500; n += 1) {
      const opened = openDelve(emptyDelves(), {
        heroId: HERO,
        entranceId: 'silesia.10-3',
        secret: `${SEED}-${n}`,
        profile: DELVE_PROFILES[n % DELVE_PROFILES.length],
      });
      let { delves, record } = opened;
      for (const { index, kind } of opened.record.levels) {
        kinds.add(kind);
        if (index > 0)
          ({ delves, record } = enterDelveLevel(delves, record, { heroId: HERO, index }));
        const world = createDelveWorld(record, HERO, NO_GEAR, testGame());
        const label = `${n}/${index} ${currentLevelOf(record).kind}`;
        const open = walkable(world);
        const arrival = coordinateKey(world.heroCoordinates!);
        expect(reachedFrom(arrival, open).size, label).toBe(open.size);
        const up = world.map.tiles.find(
          (tile) => tokenOn(world.map, tile)?.hexobjectKey === CAVE_EXIT,
        )!;
        expect(hexDistance(up.coordinates, world.heroCoordinates!), label).toBe(1);
      }
    }
    expect([...kinds].sort()).toEqual([...DELVE_LEVEL_KINDS].sort());
  }, 120_000);
});

describe('the tier of the boss', () => {
  function fightOn(profileId: string, squad: string) {
    const { run } = bottom(profileId);
    const target = placedSquads(run.world.map).find(
      (placed) => placed.squad.hexobjectKey === squad,
    )!;
    target.tile.isRevealed = true;
    teleportHero(run.world, {
      ...getHexNeighbors(target.tile.coordinates).find((hex) =>
        run.world.map.tiles.some(
          (tile) =>
            coordinateKey(tile.coordinates) === coordinateKey(hex) &&
            tokenIdOn(run.world.map, tile) === null,
        ),
      )!,
    });
    const attack = actWorld(rich(run), {
      heroId: HERO,
      coordinates: target.tile.coordinates,
      actionType: EHexActionType.ATTACK,
      toolKey: HEXOBJECT_KEYS.HAND,
      now: 1_000,
    });
    if (!attack.ok) throw new Error(attack.code);
    expect(findSquad(attack.world.map, attack.world.engagement!.squadId)).not.toBeNull();
    const started = battleWorld(
      { ...run, world: attack.world, progress: attack.progress, inventory: attack.inventory },
      { kind: 'start', heroId: HERO } as never,
    );
    if (!started.ok) throw new Error(started.code);
    return { tier: worldDropContext(run.world).mapTier, fight: started.world.battle!.dropContext! };
  }

  it.skip.each(DELVE_PROFILES.map(({ id }) => [id] as const))(
    '%s: the boss fight is one tier higher, the level and its other squads are not',
    (profileId) => {
      const profile = delveProfileOf(profileId);
      const boss = fightOn(profileId, profile.boss.squad);
      expect(boss.tier).toBe(profile.tier);
      expect(boss.fight.mapTier).toBe(profile.tier + 1);
      expect(fightOn(profileId, 'lone-skeleton').fight.mapTier).toBe(profile.tier);
    },
  );
});
