import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../commands/types';
import { EHexActionType } from '../enums/hex-action-type';
import { take } from '../token-interaction/back-face-test-setup';
import { after, applied, expectRefused, pile } from '../token-interaction/harvest-play-test-setup';
import { harvest, toolRun } from '../token-interaction/harvest-test-setup';
import {
  actionFor,
  bareHanded,
  productionPile,
} from '../token-interaction/production-harvest-test-setup';
import { arrived, consumedIn, goHome, goInside } from '../token-interaction/secret-cave-test-setup';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { FREE, idsAt, put } from '../world/drawn-token-test-setup';
import { croupierOf } from '../world/game-boards';
import type { WorldRun } from '../world/world-commands';
import { foldQuestEvents } from './quest-hook';
import { ALL_QUESTS } from './all-quests';
import { event, progressWith } from './quest-test-setup';

const { MINE } = EHexActionType;
const QUEST_OF = { tree: 'woodcutter', boulder: 'stonebreaker' } as const;

function counter(...questIds: string[]) {
  const progress = progressWith(50);
  progress.quests.active = questIds.map((questId) => ({ questId, progress: 0, state: 'active' }));
  let folded = progress;
  const count = (events: readonly DomainEvent[]) => {
    ({ progress: folded } = foldQuestEvents({ progress: folded, events: [...events] }));
    return folded.quests.active.map((entry) => entry.progress);
  };
  return { count, active: () => folded.quests.active };
}

describe('REQ-RT-050 REQ-RT-051 a quest counts successful harvests', () => {
  it('REQ-RT-050 the two quests match the action and the resource of the event', () => {
    expect(ALL_QUESTS.woodcutter.objective).toMatchObject({
      event: 'RESOURCE_HARVESTED',
      where: { action: 'CUT', hexobjectKey: 'tree' },
      target: 10,
    });
    expect(ALL_QUESTS.stonebreaker.objective).toMatchObject({
      event: 'RESOURCE_HARVESTED',
      where: { action: 'MINE', hexobjectKey: 'boulder' },
      target: 8,
    });
  });

  it.each([
    ['tree', 'wooden-log', [1, 0]],
    ['boulder', 'stone', [0, 1]],
    ['boulder', 'diamond', [0, 1]],
  ] as const)('REQ-RT-051 a %s that shows a %s counts once, its TAKE does not', (...row) => {
    const [kind, item, expected] = row;
    const { world, top } = productionPile(kind, 1, item);
    const { run, axe, pickaxe } = toolRun(world);
    const { count } = counter(QUEST_OF.tree, QUEST_OF.boulder);

    const outcome = applied(harvest(run, kind === 'tree' ? axe : pickaxe, top, actionFor(kind)));
    expect(count(outcome.events)).toEqual(expected);

    const taken = applied(take(bareHanded(after(run, outcome)), top));
    expect(count(taken.events)).toEqual(expected);
  });

  it('REQ-RT-051 a cave counts once, its ENTER and its return do not', () => {
    const { world, top } = productionPile('boulder', 3, 'cave-entrance');
    const { run, pickaxe } = toolRun(world);
    const { count } = counter(QUEST_OF.boulder);
    const outcome = applied(harvest(run, pickaxe, top, MINE));
    expect(count(outcome.events)).toEqual([1]);

    const { inside, run: visit } = goInside(world, top, outcome.progress);
    expect(count(inside.events)).toEqual([1]);
    const home = arrived(goHome(visit));
    expect(consumedIn(home)).toHaveLength(1);
    expect(count(home.events)).toEqual([1]);
  });

  it('REQ-RT-051 a refused harvest, a foreign target and another action do not count', () => {
    const { world, ids } = pile('boulder', 2);
    const { run, axe, pickaxe } = toolRun(world);
    const { count } = counter(QUEST_OF.tree, QUEST_OF.boulder);
    expectRefused(run, () => harvest(run, axe, ids[1], MINE), 'INVALID_ACTION');
    expect(count(harvest(run, pickaxe, ids[0], MINE).events)).toEqual([0, 0]);
    for (const payload of [
      { action: 'MINE', hexobjectKey: 'tree' },
      { action: 'CUT', hexobjectKey: 'boulder' },
      { action: 'TAKE', hexobjectKey: 'boulder' },
    ])
      expect(count([event('RESOURCE_HARVESTED', payload)])).toEqual([0, 0]);
    expect(
      count([event('TOKEN_STATE_CHANGED', { action: 'MINE', hexobjectKey: 'boulder' })]),
    ).toEqual([0, 0]);
  });

  it('REQ-RT-051 an empty back of a fixture counts once', () => {
    const payload = { action: 'MINE', hexobjectKey: 'boulder', outcome: { type: 'EMPTY' } };
    expect(counter(QUEST_OF.boulder).count([event('RESOURCE_HARVESTED', payload)])).toEqual([1]);
  });

  it('REQ-RT-052 five boulders give five steps and eight make the quest ready', () => {
    const { world } = pile('boulder', 0);
    const { count, active } = counter(QUEST_OF.boulder);
    const { run, pickaxe } = toolRun(world, 50);
    let current: WorldRun = run;
    const boulder: THexobjectKey = 'boulder';
    const steps = Array.from({ length: 8 }, () => {
      put(world, FREE, boulder);
      const [id] = idsAt(world, FREE);
      const outcome = applied(harvest(current, pickaxe, id, MINE));
      current = after(current, outcome);
      croupierOf(world.map).removeToken(world.map, id);
      return count(outcome.events)[0];
    });

    expect(steps).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(active()).toEqual([{ questId: 'stonebreaker', progress: 8, state: 'ready' }]);
  });
});
