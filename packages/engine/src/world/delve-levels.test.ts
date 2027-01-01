import { heroCellOf } from './hero-presence';
import { describe, expect, it } from 'vitest';
import { DELVE_PROFILES } from '../content/delves';
import { DELVE_LEVEL_KINDS } from '../delves/delve-levels';
import { currentLevelOf, emptyDelves, enterDelveLevel, openDelve } from '../delves/delve-record';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import {
  coordinateKey,
  getHexNeighbors,
  hexDistance,
  parseCoordinateKey,
} from '../utils/hex-utils';
import { walledForBoardWalk } from '../content/squad-keys';
import { createDelveWorld } from './delve-world';
import {
  HERO,
  SEED,
  changeLevel,
  enterGateAt,
  freeBeside,
  inside,
  place,
  rich,
  through,
  travel,
  types,
} from './delve-world-test-setup';
import { type ServerWorld } from './server-world';
import { stepWorld } from './world-commands';
import { NO_GEAR } from './hero-sight-test-setup';
import { testGame } from './game-boards-test-setup';
import { tokenOn } from './token-commands';
import { withTestHeroBack } from './hero-presence-test-setup';

const SOUTH = 'silesia-cave-south';
const { DELVE_DESCENT, CAVE_EXIT } = HEXOBJECT_KEYS;

function bottom(profileId: string) {
  const table = inside(profileId);
  let { run } = table;
  const { length } = run.progress.delves!.records[table.gate.id].levels;
  const visited = [run.world.map.id];
  for (let index = 1; index < length; index += 1) {
    run = changeLevel(table, run, 'DESCEND_DELVE');
    visited.push(run.world.map.id);
  }
  return { ...table, run, visited };
}

function backAtEntry(profileId: string) {
  const table = bottom(profileId);
  let { run } = table;
  for (let index = table.visited.length - 1; index > 0; index -= 1)
    run = changeLevel(table, run, 'ASCEND_DELVE');
  return { ...table, run };
}

describe('REQ-DELVE-004 a delve with several levels', () => {
  it('REQ-DELVE-004 an entrance resumes on the level where the hero was', () => {
    const table = inside(SOUTH);
    const down = changeLevel(table, table.run, 'DESCEND_DELVE');
    const step = stepWorld(down, freeBeside(down.world).coordinates);
    if (!step.ok) throw new Error(step.code);
    const left = { ...heroCellOf(step.world)! };
    step.world.returnHex = { ...left };
    table.save(step.world);

    const again = travel(
      {
        ...table.run,
        world: table.docs.get('silesia-1')!,
        progress: rich({ ...down, progress: step.progress }).progress,
      },
      table.gate.coordinates,
    );

    expect(again.destination.map.id).toBe(down.world.map.id);
    expect(heroCellOf(again.destination)).toEqual(left);
  });

  it('REQ-DELVE-004 a descent outside a delve leads nowhere', () => {
    const table = inside(SOUTH);
    const surface = withTestHeroBack(table.docs.get('silesia-1')!);
    const spot = place(surface, DELVE_DESCENT);

    expect(enterGateAt({ ...table.run, world: surface }, spot)).toMatchObject({
      ok: false,
      code: 'DIMENSION_RELATION_FORBIDDEN',
    });
  });

  it('REQ-DELVE-004 walking out through level 1 releases every built level', () => {
    const table = backAtEntry(SOUTH);

    const { out } = through(table, table.run, CAVE_EXIT);

    expect(out.destination.locationKey).toBe('silesia');
    expect(hexDistance(heroCellOf(out.destination)!, table.gate.coordinates)).toBe(1);
    expect([...out.removed].sort()).toEqual([...table.visited].sort());
    expect(out.progress.delves?.records).toEqual({});
  });
});

describe('REQ-DELVE-021 the retreat is free', () => {
  it.each(DELVE_PROFILES.map(({ id }) => [id] as const))(
    'REQ-DELVE-021 %s: the way out costs 0 Will and works at 0 Will',
    (profileId) => {
      const table = backAtEntry(profileId);
      table.run.progress.knowledge.current = 0;

      const { out } = through(table, table.run, CAVE_EXIT);

      expect(out.progress.knowledge.current).toBe(0);
      expect(types(out)).not.toContain('WILL_SPENT');
      expect(out.destination.locationKey).toBe('silesia');
    },
  );

  function walkable(world: ServerWorld): Set<string> {
    return new Set(
      world.map.cells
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
      const { columnIndex, rowIndex } = parseCoordinateKey(key);
      queue.push(...getHexNeighbors({ columnIndex, rowIndex }).map(coordinateKey));
    }
    return reached;
  }

  it.skip('REQ-DELVE-021 500 seeds: from every floor hex of every level a path of steps leads to the way up @needs-tokens:drawn', () => {
    const kinds = new Set<string>();
    for (let n = 0; n < 500; n += 1) {
      const opened = openDelve(emptyDelves(), {
        heroId: HERO,
        entranceId: 'silesia.10:3',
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
        const arrival = coordinateKey(heroCellOf(world)!);
        expect(reachedFrom(arrival, open).size, label).toBe(open.size);
        const up = world.map.cells.find(
          (tile) => tokenOn(world.map, tile)?.hexobjectKey === CAVE_EXIT,
        )!;
        expect(hexDistance(up.coordinates, heroCellOf(world)!), label).toBe(1);
      }
    }
    expect([...kinds].sort()).toEqual([...DELVE_LEVEL_KINDS].sort());
  }, 120_000);
});
