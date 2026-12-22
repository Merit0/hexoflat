import { describe, expect, it } from 'vitest';
import { putObject, runOf, tileOf } from '../chests/chest-test-setup';
import { contentKey } from '../content/content-keys';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testBoard, testGame } from './game-boards-test-setup';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';
import { stepWorld, type WorldRun } from './world-commands';
import { UnexploredHeroCellError, walkWorld, worldReachOf } from './world-walk';
import { PLAIN_WALK, reachPath } from './world-walk-test-setup';
import { heroCellOf } from './hero-presence';
import { serializeWorld, worldWalkSchema } from './server-world';

import { deriveStream } from '../utils/random-seeded';
import { coordinateKey } from '../utils/hex-utils';

const at = (columnIndex: number, rowIndex = 2) => ({ columnIndex, rowIndex });

function scene(will = 50) {
  const game = testGame();
  const world = createServerWorld('silesia', 'walk', 'walk-seed', 'hero-1', NO_GEAR, game);
  world.map = testBoard({ id: 'walk', width: 7, height: 7, background: 'ground.png' });
  for (const tile of world.map.cells) tile.isRevealed = true;
  teleportHero(world, at(2));
  const run = runOf(world);
  run.progress.knowledge.current = will;
  return run;
}

function walk(run: WorldRun, target: ReturnType<typeof at>) {
  return walkWorld(run, target, PLAIN_WALK);
}

function coordinates(outcome: ReturnType<typeof walk>) {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome.walk.steps.map((step) => step.coordinates);
}

describe('WORLD_MOVE_TO', () => {
  it('REQ-MOVE-01 walks a shortest route on open ground', () => {
    expect(coordinates(walk(scene(), at(5)))).toEqual([at(3), at(4), at(5)]);
  });

  it('REQ-MOVE-02 breaks ties by fixed hex neighbour order', () => {
    expect(coordinates(walk(scene(), at(3, 3)))).toEqual([at(3), at(3, 3)]);
  });

  it('REQ-MOVE-03 detours around an impassable cell', () => {
    const run = scene();
    Object.assign(tileOf(run.world, at(3)), { cellType: 'water' });
    expect(coordinates(walk(run, at(4)))).toEqual([at(2, 1), at(3, 1), at(4)]);
  });

  it('REQ-MOVE-04 refuses an unreachable target without changing state', () => {
    const run = scene();
    Object.assign(tileOf(run.world, at(4)), { cellType: 'water' });
    const before = structuredClone({ world: serializeWorld(run.world), progress: run.progress });

    expect(walk(run, at(4))).toMatchObject({ ok: false, code: 'NO_ROUTE' });
    expect({ world: serializeWorld(run.world), progress: run.progress }).toEqual(before);
  });

  it('REQ-MOVE-05 refuses a hidden target without changing state', () => {
    const run = scene();
    tileOf(run.world, at(3)).isRevealed = false;
    const before = structuredClone({ world: serializeWorld(run.world), progress: run.progress });

    const result = walk(run, at(3));

    expect(result).toMatchObject({ ok: false, code: 'TARGET_HIDDEN' });
    expect(result).not.toHaveProperty('walk');
    expect(result).not.toHaveProperty('at');
    expect({ world: serializeWorld(run.world), progress: run.progress }).toEqual(before);
  });

  it('REQ-MOVE-06 detours around fog even when a step would reveal the shortcut', () => {
    const run = scene();
    tileOf(run.world, at(3)).isRevealed = false;
    expect(coordinates(walk(run, at(4)))).toEqual([at(2, 1), at(3, 1), at(4)]);
  });

  it('REQ-MOVE-07 stops after the last affordable step', () => {
    const result = walk(scene(2), at(6));
    expect(coordinates(result)).toEqual([at(3), at(4)]);
    expect(result).toMatchObject({
      ok: true,
      walk: { stopReason: 'STEP_REFUSED', code: 'INSUFFICIENT_WILL', at: at(5) },
      progress: { steps: 2, knowledge: { current: 0 } },
      world: { heroCoordinates: at(4) },
    });
  });

  it('REQ-MOVE-12 refuses the first unaffordable step without changing the shared map', () => {
    const run = scene(0);
    tileOf(run.world, at(5)).isRevealed = false;
    putObject(run.world, at(5), contentKey('archer-watch'));
    const before = structuredClone({ world: serializeWorld(run.world), progress: run.progress });

    expect(walk(run, at(4))).toMatchObject({
      ok: false,
      code: 'INSUFFICIENT_WILL',
      at: at(3),
    });
    expect({ world: serializeWorld(run.world), progress: run.progress }).toEqual(before);
  });

  it('REQ-MOVE-29 rejects a refused step receipt without its cell', () => {
    const receipt = { steps: [], stopReason: 'STEP_REFUSED', code: 'INSUFFICIENT_WILL' };

    expect(worldWalkSchema.safeParse(receipt).success).toBe(false);
  });

  it('REQ-MOVE-13 passes an intermediate connector to reach a hex on the same board', () => {
    const run = scene();
    teleportHero(run.world, at(2, 0));
    Object.assign(tileOf(run.world, at(3, 0)), { mapConnector: 'N' });

    const result = walk(run, at(4, 0));

    expect(coordinates(result)).toEqual([at(3, 0), at(4, 0)]);
    expect(result).toMatchObject({
      ok: true,
      walk: { stopReason: 'TARGET_REACHED' },
      world: { map: { id: run.world.map.id }, heroCoordinates: at(4, 0) },
    });
  });

  it('REQ-MOVE-14 requests a crossing when the target is a connector', () => {
    const run = scene();
    Object.assign(tileOf(run.world, at(4)), { mapConnector: 'N' });

    const result = walk(run, at(4));

    expect(coordinates(result)).toEqual([at(3), at(4)]);
    expect(result).toMatchObject({ ok: true, walk: { stopReason: 'MAP_CONNECTOR' } });
  });

  it('REQ-MOVE-08 one hex pays and reveals exactly as the internal step', () => {
    const run = scene();
    const reference = scene();
    tileOf(run.world, at(4)).isRevealed = false;
    tileOf(reference.world, at(4)).isRevealed = false;
    const old = stepWorld(reference, at(3));
    const result = walk(run, at(3));

    expect(result).toMatchObject({
      ok: true,
      events: old.events,
      walk: { stopReason: 'TARGET_REACHED', steps: [{ revealed: [{ coordinates: at(4) }] }] },
      progress: { knowledge: { current: 49 } },
    });
  });

  it('REQ-MOVE-11 stops on the first step into a watcher zone', () => {
    const run = scene();
    putObject(run.world, at(4), contentKey('archer-watch'));

    const result = walk(run, at(3, 3));

    expect(coordinates(result)).toEqual([at(3)]);
    expect(result).toMatchObject({
      ok: true,
      walk: { stopReason: 'AMBUSH' },
      world: { heroCoordinates: at(3), engagement: { ambush: true } },
    });
  });
});

describe('WORLD_MOVE_TO targeting the occupied hex', () => {
  it('REQ-MOVE-24 requests a crossing from the occupied connector without a step', () => {
    const run = scene(0);
    Object.assign(tileOf(run.world, at(2)), { mapConnector: 'N' });
    const before = structuredClone(run.progress);

    const result = walk(run, at(2));

    expect(result).toMatchObject({
      ok: true,
      walk: { stopReason: 'MAP_CONNECTOR', steps: [] },
      events: [],
      effects: [],
    });
    if (!result.ok) throw new Error(result.code);
    expect(heroCellOf(result.world)).toEqual(at(2));
    expect(result.progress).toEqual(before);
  });

  it('REQ-MOVE-17 refuses the occupied ordinary hex without changing state', () => {
    const run = scene();
    const before = structuredClone({ world: serializeWorld(run.world), progress: run.progress });

    const result = walk(run, at(2));

    expect(result).toMatchObject({
      ok: false,
      code: 'INVALID_TARGET',
    });
    expect(result).not.toHaveProperty('walk');
    expect(result).not.toHaveProperty('at');
    expect({ world: serializeWorld(run.world), progress: run.progress }).toEqual(before);
  });
});

describe('world reach', () => {
  it('REQ-MOVE-27 reports each open route length and cost from the hero hex', () => {
    const run = scene();
    const reach = worldReachOf(run.world, run);

    expect(reach.find(({ at: entry }) => coordinateKey(entry) === '5:2')).toEqual({
      at: at(5),
      via: at(4),
      steps: 3,
      cost: 3,
    });
    const lengths = reach.map(({ at: target }) => {
      const { path, origin } = reachPath(reach, target);
      return { origin, steps: path.length };
    });
    expect(lengths).toEqual(reach.map(({ steps }) => ({ origin: at(2), steps })));
  });

  it('REQ-MOVE-28 walks the same via-chain for seeded reachable targets', () => {
    const rng = deriveStream('reach-route', 'targets');
    const run = scene();
    Object.assign(tileOf(run.world, at(3)), { cellType: 'water' });
    const reach = worldReachOf(run.world, run);
    const targets = Array.from({ length: 20 }, () => reach[Math.floor(rng() * reach.length)].at);
    const walks = targets.map((target) => {
      const current = scene();
      Object.assign(tileOf(current.world, at(3)), { cellType: 'water' });
      return coordinates(walk(current, target));
    });

    expect(walks).toEqual(targets.map((target) => reachPath(reach, target).path));
    expect(worldReachOf(run.world, run)).toEqual(reach);
  });

  it('REQ-MOVE-29 excludes blocked and hidden hexes from every via-chain', () => {
    const run = scene();
    Object.assign(tileOf(run.world, at(3)), { cellType: 'water' });
    tileOf(run.world, at(3, 3)).isRevealed = false;

    const reach = worldReachOf(run.world, run);

    expect(reach.flatMap(({ at: target, via }) => [target, via])).not.toContainEqual(at(3));
    expect(reach.flatMap(({ at: target, via }) => [target, via])).not.toContainEqual(at(3, 3));
    expect(reach.find(({ at: target }) => coordinateKey(target) === '4:2')).toMatchObject({
      steps: 3,
      cost: 3,
    });
    expect(reach.map((entry) => entry.at)).not.toContainEqual(at(2));
  });

  it('REQ-MOVE-30 prices the same Will as a walk along the route', () => {
    const run = scene();
    const reach = worldReachOf(run.world, run);
    const entry = reach.find(({ at: target }) => coordinateKey(target) === '6:2')!;
    const outcome = walk(run, entry.at);
    if (!outcome.ok) throw new Error(outcome.code);

    expect(run.progress.knowledge.current - outcome.progress.knowledge.current).toBe(entry.cost);
  });
});

it('REQ-MOVE-37 reach is empty while a world ambush is open', () => {
  const run = scene();
  putObject(run.world, at(4), contentKey('archer-watch'));
  const moved = walk(run, at(3));
  if (!moved.ok) throw new Error(moved.code);

  expect(moved.world.engagement?.ambush).toBe(true);
  expect(worldReachOf(moved.world, moved)).toEqual([]);
  expect(walk({ ...run, ...moved }, at(2))).toMatchObject({ ok: false, code: 'BATTLE_OPEN' });
});

it('REQ-MOVE-38 rejects reach with an unexplored hero cell', () => {
  const run = scene();
  tileOf(run.world, at(2)).isRevealed = false;

  expect(() => worldReachOf(run.world, run)).toThrow(UnexploredHeroCellError);
});
