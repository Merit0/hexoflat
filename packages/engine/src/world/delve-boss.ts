import type { ProgressState } from '../aggregates/progress-state';
import type { DomainEvent } from '../commands/types';
import { DELVE_PROFILES, delveProfileOf } from '../content/delves';
import { isDelveLocation } from '../registry/location-key';
import { openDelveAt, type DelveRecord } from '../delves/delve-record';
import { applyEffectsCommand } from '../effects/apply-effects';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { engagedSquads } from '../squads/squad-state';
import type { SquadWorld } from '../squads/squad-actions';
import type { ServerWorld } from './server-world';
import type { TravelRun } from './travel-types';

const { DELVE_EXIT_PORTAL, STONE_WALL } = HEXOBJECT_KEYS;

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
  const portal = world.map.tiles.find(
    ({ hexobject, hiddenObject }) =>
      (hiddenObject ?? hexobject)?.hexobjectKey === DELVE_EXIT_PORTAL,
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

function legacyBossKey({ descriptor, locationKey }: ServerWorld): string | undefined {
  if (
    !isDelveLocation(locationKey) ||
    descriptor?.kind !== 'RECIPE' ||
    !DELVE_PROFILES.some(({ bossRecipe }) => bossRecipe === descriptor.recipeId) ||
    descriptor.version >= 3
  )
    return undefined;
  const key = descriptor.params?.boss;
  return typeof key === 'string' ? key : HEXOBJECT_KEYS.BONE_COURT;
}

export function restoreLegacyBossPortal(world: ServerWorld): void {
  const boss = legacyBossKey(world);
  if (!boss) return;
  const portal = world.map.tiles.find(
    ({ hexobject }) => hexobject?.hexobjectKey === DELVE_EXIT_PORTAL,
  );
  if (!portal?.hexobject) return;
  if (!world.map.tiles.some(({ hexobject }) => hexobject?.hexobjectKey === boss)) {
    portal.isRevealed = true;
    return;
  }
  portal.hiddenObject = portal.hexobject;
  portal.hexobject = HexObjectFactory.create(
    STONE_WALL,
    portal.coordinates,
    undefined,
    portal.hiddenObject.id,
  );
  world.map.config = world.map.config.map((cell) =>
    cell.hexobject?.hexobjectKey === DELVE_EXIT_PORTAL
      ? { ...cell, hexobject: { hexobjectKey: STONE_WALL } }
      : cell,
  );
}

export function withLegacyBossVictory(
  progress: ProgressState,
  run: Pick<TravelRun, 'world' | 'loadById'>,
): ProgressState {
  const { world } = run;
  const record = openDelveAt(progress.delves, world.mapId);
  if (!record || record.bossDefeated) return progress;
  const mapId = record.levels.find(({ kind }) => kind === 'boss')?.mapId;
  if (!mapId) return progress;
  const level = mapId === world.mapId ? world : run.loadById(mapId);
  const boss = level && legacyBossKey(level);
  if (!boss || !level || level.map.tiles.some(({ hexobject }) => hexobject?.hexobjectKey === boss))
    return progress;
  return level.map.tiles.some(({ hexobject }) => hexobject?.hexobjectKey === DELVE_EXIT_PORTAL)
    ? recordVictory(progress, record)
    : progress;
}
