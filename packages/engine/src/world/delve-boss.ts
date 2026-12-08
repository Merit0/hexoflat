import type { ProgressState } from '../aggregates/progress-state';
import type { DomainEvent } from '../commands/types';
import { delveProfileOf } from '../content/delves';
import { delveDescentKey } from '../delves/delve-level-keys';
import { openDelveAt, type DelveRecord } from '../delves/delve-record';
import { applyEffectsCommand } from '../effects/apply-effects';
import { engagedSquads } from '../squads/squad-state';
import type { SquadWorld } from '../squads/squad-actions';
import type { ServerWorld } from './server-world';
import { coveredOrTopTokenOn } from './token-commands';

function bossRecord(progress: ProgressState, mapId: string): DelveRecord | undefined {
  const record = openDelveAt(progress.delves, mapId);
  return record?.levels.some((level) => level.kind === 'boss' && level.mapId === mapId)
    ? record
    : undefined;
}

function recordVictory(progress: ProgressState, record: DelveRecord): ProgressState {
  const delves = progress.delves!;
  return {
    ...progress,
    delves: {
      ...delves,
      records: { ...delves.records, [record.entranceId]: { ...record, bossDefeated: true } },
    },
  };
}

export function wonDelveBoss(
  progress: ProgressState,
  world: ServerWorld,
  battle: SquadWorld,
): DelveRecord | undefined {
  if (battle.battle?.outcome !== 'victory' || !battle.engagement) return undefined;
  const record = bossRecord(progress, world.mapId);
  if (!record || record.bossDefeated) return undefined;
  const builtBoss = world.descriptor?.kind === 'RECIPE' ? world.descriptor.params?.boss : undefined;
  const key =
    typeof builtBoss === 'string' ? builtBoss : delveProfileOf(record.profileId).boss.squad;
  return engagedSquads(world.map, battle.engagement)?.some(
    ({ squad }) => squad.hexobjectKey === key,
  )
    ? record
    : undefined;
}

export function revealBossExit(
  progress: ProgressState,
  world: ServerWorld,
  record: DelveRecord,
): { progress: ProgressState; events: DomainEvent[] } {
  const exit = delveDescentKey(record, 'boss');
  const portal = world.map.tiles.find(
    (tile) => coveredOrTopTokenOn(world.map, tile)?.hexobjectKey === exit,
  );
  const { events } = portal
    ? applyEffectsCommand(
        { map: world.map, heroes: {} },
        {
          type: 'APPLY_EFFECTS',
          payload: {
            effects: [
              { effectId: 'reveal-object', target: portal.coordinates },
              { effectId: 'clear-fog', target: portal.coordinates },
            ],
          },
        },
      )
    : { events: [] };
  return {
    progress: recordVictory(progress, record),
    events: [
      {
        type: 'DELVE_BOSS_DEFEATED',
        payload: { heroId: progress.knowledge.heroId, entranceId: record.entranceId },
      },
      ...events,
    ],
  };
}
