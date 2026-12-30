import { describe, expect, it } from 'vitest';
import { progressStateSchema } from '../aggregates/progress-state';
import { EHexActionType } from '../enums/hex-action-type';
import { AGGREGATES } from '../aggregates/registry';
import { recoverLostLevel } from '../world/recover-lost-level';
import { parseCoordinateKey, hexDistance } from '../utils/hex-utils';
import { shows } from '../world/back-pool-test-setup';
import { closeDelveAt } from '../world/delve-world';
import { CAVE, FREE, idAt, idsAt, reload, tokenAt } from '../world/drawn-token-test-setup';
import { exploreCells } from '../world/exploration-test-setup';
import { croupierOf } from '../world/game-boards';
import { heroCellOf } from '../world/hero-presence';
import { teleportHero } from '../world/hero-presence-test-setup';
import { storedBoardOf } from '../world/saved-board-test-setup';
import { tokenOnBoard } from '../world/token-commands';
import { travelWorld } from '../world/travel';
import {
  besideCell,
  enter,
  HAND,
  SCHEME,
  stateOf,
  travelRun,
  viewOf,
} from './back-face-test-setup';
import { after, applied, BESIDE, willOf } from './harvest-play-test-setup';
import { harvest, offeredTo, toolRun } from './harvest-test-setup';
import {
  arrived,
  consumedIn,
  exitOf,
  goHome,
  goInside,
  insideRun,
  minedCave,
} from './secret-cave-test-setup';

const { MINE } = EHexActionType;
const SINGLE_USE = {
  activeFace: 'BACK',
  outcome: shows('cave-entrance'),
  back: { construction: { delveProfileId: SCHEME } },
  lifecycle: { consumeOn: 'SUCCESSFUL_RETURN' },
};

describe('REQ-RT-057 the source of a secret cave during the visit', () => {
  it.each([5, 3, 1])('REQ-RT-057 the boulder stays on its back above a stack of %i', (count) => {
    const { world, ids, top, mined } = minedCave(count);
    const turned = structuredClone(tokenOnBoard(world.map, top)!);
    expect(turned.twoSided).toEqual(SINGLE_USE);
    expect(offeredTo(travelRun(world), top)).toContainEqual([HAND, 'ENTER']);

    const { inside } = goInside(world, top, mined.progress);

    expect(Object.values(inside.progress.delves!.records)).toMatchObject([
      { profileId: SCHEME, originTokenId: top, status: 'OPEN' },
    ]);
    expect(tokenOnBoard(world.map, top)).toEqual(turned);
    expect(idsAt(world, FREE)).toEqual(ids);
    expect(consumedIn(inside)).toEqual([]);
  });
});

describe('REQ-RT-058 a successful return', () => {
  it.each([5, 3])('REQ-RT-058 REQ-RT-059 a stack of %i boulders loses only its cave', (count) => {
    const { world, ids, top, mined, pickaxe } = minedCave(count);
    const { run } = goInside(world, top, mined.progress);
    const lower = ids.slice(0, -1);
    const kept = lower.map((id) => structuredClone(tokenOnBoard(world.map, id)));

    const home = arrived(goHome(run));

    expect(consumedIn(home)).toEqual([
      {
        type: 'ENTRANCE_CONSUMED',
        payload: {
          heroId: run.heroId,
          tokenId: top,
          hexobjectKey: 'boulder',
          at: parseCoordinateKey(FREE),
        },
      },
    ]);
    expect(home.progress.delves!.records).toEqual({});
    expect(willOf(home)).toBe(willOf(run));
    expect(tokenOnBoard(world.map, top)).toBeNull();
    expect(idsAt(world, FREE)).toEqual(lower);
    expect(lower.map((id) => tokenOnBoard(world.map, id))).toEqual(kept);
    expect(hexDistance(heroCellOf(world)!, parseCoordinateKey(FREE))).toBe(1);

    const next = { ...toolRun(world).run, progress: home.progress, inventory: mined.inventory };
    expect(offeredTo(next, lower.at(-1)!)).toEqual([[pickaxe, MINE]]);
    expect(harvest(next, pickaxe, lower.at(-1)!, MINE)).toMatchObject({ ok: true });
    expect(idsAt(reload(reload(world)), FREE)).toEqual(lower);
  });

  it('REQ-RT-060 a single boulder leaves its cell empty', () => {
    const { world, top, mined } = minedCave(1);

    arrived(goHome(goInside(world, top, mined.progress).run));

    expect(idsAt(world, FREE)).toEqual([]);
    expect(idsAt(reload(world), FREE)).toEqual([]);
  });

  it('REQ-RT-058 the older gate travel consumes the same boulder', () => {
    const { world, ids, top, mined } = minedCave(3);
    const { run } = goInside(world, top, mined.progress);

    const home = arrived(travelWorld(run, { kind: 'gate', coordinates: exitOf(run.world).at }));

    expect(consumedIn(home)).toHaveLength(1);
    expect(idsAt(world, FREE)).toEqual(ids.slice(0, -1));
  });

  it.each([false, true])(
    'REQ-RT-059 the next boulder opens a new cave, boss defeated: %s',
    (boss) => {
      const { world, ids, top, mined, pickaxe } = minedCave(3, 2);
      const { run } = goInside(world, top, mined.progress);
      const [visit] = Object.values(run.progress.delves!.records);
      visit.bossDefeated = boss;
      const home = arrived(goHome(run));
      const next = ids.at(-2)!;
      teleportHero(world, parseCoordinateKey(BESIDE));
      const tools = { ...toolRun(world).run, progress: home.progress, inventory: mined.inventory };

      const again = after(tools, applied(harvest(tools, pickaxe, next, MINE)));
      const second = goInside(world, next, again.progress);

      const [record] = Object.values(second.inside.progress.delves!.records);
      expect(record).toMatchObject({ originTokenId: next, status: 'OPEN' });
      expect(record.seed).not.toBe(visit.seed);
      arrived(goHome(second.run));
      expect(idsAt(world, FREE)).toEqual(ids.slice(0, 1));
    },
  );
});

describe('REQ-RT-061 a standalone entrance', () => {
  it('REQ-RT-061 the drawn cave has no origin, stays and opens again', () => {
    const world = besideCell(CAVE, '11:3');
    const before = structuredClone(tokenAt(world, CAVE));
    const { inside, run } = goInside(world, idAt(CAVE), travelRun(world).progress);
    const [record] = Object.values(inside.progress.delves!.records);
    expect(record).not.toHaveProperty('originTokenId');

    const home = arrived(goHome(run));

    expect(consumedIn(home)).toEqual([]);
    expect(tokenAt(world, CAVE)).toEqual(before);
    teleportHero(world, parseCoordinateKey('11:3'));
    expect(enter(travelRun(world, { progress: home.progress }), idAt(CAVE))).toMatchObject({
      ok: true,
    });
  });
});

describe('REQ-RT-062 REQ-RT-064 the saved entrance', () => {
  it('REQ-RT-062 the progress keeps the origin and the board keeps the rule', () => {
    const { world, top, mined } = minedCave(3);
    const { run } = goInside(world, top, mined.progress);
    const saved: unknown = JSON.parse(JSON.stringify(run.progress));

    const loaded = progressStateSchema.parse(saved);

    expect(loaded.delves).toEqual(run.progress.delves);
    expect(tokenOnBoard(reload(reload(world)).map, top)?.twoSided).toEqual(SINGLE_USE);
    const home = arrived(goHome({ ...run, progress: loaded }));
    expect(consumedIn(home)).toHaveLength(1);
  });

  it('REQ-RT-064 a cave that nobody entered stays open after a load', () => {
    const { world, ids, top } = minedCave(3);
    const loaded = reload(reload(world));
    croupierOf(loaded.map).restoreTokenSerial(croupierOf(world.map).nextTokenSerial);
    exploreCells(loaded.map, parseCoordinateKey(FREE));
    teleportHero(loaded, parseCoordinateKey(BESIDE));

    expect(idsAt(loaded, FREE)).toEqual(ids);
    expect(enter(travelRun(loaded), top)).toMatchObject({ ok: true });
  });

  it('REQ-RT-062 the client learns neither the rule nor the origin', () => {
    const { world, top, mined } = minedCave(3);
    const { run } = goInside(world, top, mined.progress);
    const sent = AGGREGATES.progress.project(run.progress, { rngSeed: 'seed' }, run.now);

    expect(JSON.stringify([viewOf(world, top), sent])).not.toMatch(
      /lifecycle|consumeOn|originTokenId/,
    );
  });
});

describe('REQ-RT-063 a refused way in or out', () => {
  it('REQ-RT-063 a refused ENTER keeps the boulder and the board', () => {
    const { world, top, mined } = minedCave(3);
    const poor = travelRun(world, { progress: structuredClone(mined.progress) });
    poor.progress.knowledge.current = 0;
    const before = stateOf(poor);

    expect(enter(poor, top)).toMatchObject({ ok: false, code: 'INSUFFICIENT_WILL' });

    expect(stateOf(poor)).toEqual(before);
  });

  it('REQ-RT-063 a refused return keeps the boulder, a later one takes it', () => {
    const { world, ids, top, mined } = minedCave(3);
    const { run } = goInside(world, top, mined.progress);
    const before = storedBoardOf(world);
    const lost = { ...run, loadStored: () => null, create: () => null as never };

    expect(goHome(lost)).toMatchObject({ ok: false, code: 'NO_WORLD' });
    expect(storedBoardOf(world)).toEqual(before);

    arrived(goHome(run));
    expect(idsAt(world, FREE)).toEqual(ids.slice(0, -1));
  });

  it('REQ-RT-063 a second return has no visit and takes no other boulder', () => {
    const { world, ids, top, mined } = minedCave(5);
    const { inside, run } = goInside(world, top, mined.progress);
    const exit = exitOf(run.world);
    const home = arrived(enter(run, exit.id));

    const again = enter({ ...run, world: inside.destination, progress: home.progress }, exit.id);

    expect(again.ok).toBe(false);
    expect(idsAt(world, FREE)).toEqual(ids.slice(0, -1));
  });
});

describe('REQ-RT-065 a departure that is no successful return', () => {
  const visited = () => {
    const cave = minedCave(3);
    return { ...cave, ...goInside(cave.world, cave.top, cave.mined.progress) };
  };

  it('REQ-RT-065 a death closes the cave and keeps the boulder', () => {
    const { world, ids, run } = visited();

    const events = closeDelveAt(run.progress, run.world.map.id, run.now, 'DEATH');

    expect(events).toMatchObject([{ type: 'DELVE_CLOSED', payload: { reason: 'DEATH' } }]);
    expect(idsAt(world, FREE)).toEqual(ids);
  });

  it('REQ-RT-065 a lost level frees the cave and keeps the boulder', () => {
    const { world, ids, top, run } = visited();

    const { progress } = recoverLostLevel(
      run.progress,
      run.inventory,
      run.world.map.id,
      () => null,
    );

    expect(progress.delves!.records).toEqual({});
    expect(idsAt(world, FREE)).toEqual(ids);
    expect(tokenOnBoard(world.map, top)?.twoSided).toEqual(SINGLE_USE);
  });

  it('REQ-RT-065 a hero who left another way resumes the visit, and its exit takes the boulder', () => {
    const { world, ids, top, inside } = visited();
    teleportHero(world, parseCoordinateKey(BESIDE));
    const visitor = {
      ...travelRun(world, { progress: inside.progress }),
      loadById: () => inside.destination,
    };
    expect(idsAt(world, FREE)).toEqual(ids);

    const resumed = arrived(enter(visitor, top));

    expect(resumed.destination).toBe(inside.destination);
    expect(consumedIn(arrived(goHome(insideRun(visitor, resumed))))).toHaveLength(1);
    expect(idsAt(world, FREE)).toEqual(ids.slice(0, -1));
  });
});
