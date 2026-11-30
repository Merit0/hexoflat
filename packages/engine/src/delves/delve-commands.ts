import { isDelveEntranceBlocked, type DelveAccessConfig } from './delve-access';
import { z } from 'zod';
import type { DomainEvent } from '../commands/types';
import type { DelveProfile } from '../content/delves';
import { assertNever } from '../utils/assert-never';
import {
  currentLevelOf,
  delveStatus,
  emptyDelves,
  enterDelveLevel,
  freeDelve,
  leaveDelve,
  openDelve,
  openDelveAt,
  type DelveRecord,
  type DelvesState,
} from './delve-record';

const hero = { heroId: z.string().min(1) };

export const DELVE_COMMAND_SCHEMAS = {
  ENTER_DELVE: z.strictObject({
    type: z.literal('ENTER_DELVE'),
    payload: z.strictObject({ ...hero, entranceId: z.string().min(1).max(64) }),
  }),
  LEAVE_DELVE: z.strictObject({
    type: z.literal('LEAVE_DELVE'),
    payload: z.strictObject(hero),
  }),
  EXIT_BOSS_DELVE: z.strictObject({
    type: z.literal('EXIT_BOSS_DELVE'),
    payload: z.strictObject(hero),
  }),
  DESCEND_DELVE: z.strictObject({
    type: z.literal('DESCEND_DELVE'),
    payload: z.strictObject(hero),
  }),
  ASCEND_DELVE: z.strictObject({
    type: z.literal('ASCEND_DELVE'),
    payload: z.strictObject(hero),
  }),
} as const;

export type DelveCommandType = keyof typeof DELVE_COMMAND_SCHEMAS;
export type DelveCommand = z.infer<(typeof DELVE_COMMAND_SCHEMAS)[DelveCommandType]>;

export interface DelveContext {
  dayId: number;
  entryPuzzleFailed?: boolean;
  delveAccess?: DelveAccessConfig;
  mapId: string;
  secret: string;
  profile: DelveProfile | null;
  holdsLevel(mapId: string): boolean;
}

export type DelveOutcome =
  | {
      ok: true;
      delves: DelvesState;
      events: DomainEvent[];
      entered: { record: DelveRecord; fresh: boolean } | null;
      left: string | null;
    }
  | { ok: false; code: string; events: DomainEvent[] };

function refuse(
  heroId: string,
  code: string,
  details: { entranceId?: string; closedUntilDay?: number } = {},
): DelveOutcome {
  return {
    ok: false,
    code,
    events: [{ type: 'DELVE_REJECTED', payload: { heroId, reason: code, ...details } }],
  };
}

function enter(
  delves: DelvesState,
  { heroId, entranceId }: { heroId: string; entranceId: string },
  ctx: DelveContext,
): DelveOutcome {
  const { profile, secret, dayId } = ctx;
  if (!profile) return refuse(heroId, 'NOT_A_DELVE', { entranceId });
  if (isDelveEntranceBlocked(entranceId, ctx.delveAccess))
    return refuse(heroId, 'DELVE_DISABLED', { entranceId });
  const known = delves.records[entranceId];
  const status = delveStatus(delves, entranceId, dayId);
  if (status === 'CLOSED')
    return refuse(heroId, 'DELVE_CLOSED', { entranceId, closedUntilDay: known.closedUntilDay });
  if (status === 'OPEN' && ctx.holdsLevel(currentLevelOf(known).mapId))
    return { ok: true, delves, events: [], entered: { record: known, fresh: false }, left: null };
  const freed = known
    ? freeDelve(delves, known, {
        heroId,
        reason: status === 'OPEN' ? 'LEVEL_LOST' : 'COOLDOWN',
      })
    : { delves, events: [] };
  const opened = openDelve(freed.delves, { heroId, entranceId, secret, profile });
  return {
    ok: true,
    delves: opened.delves,
    events: [...freed.events, ...opened.events],
    entered: { record: opened.record, fresh: true },
    left: null,
  };
}

function levelAt(record: DelveRecord, mapId: string): number | undefined {
  return record.levels.find((level) => level.mapId === mapId)?.index;
}

function changeLevel(
  delves: DelvesState,
  heroId: string,
  ctx: DelveContext,
  step: 1 | -1,
): DelveOutcome {
  const record = openDelveAt(delves, ctx.mapId);
  const here = record && levelAt(record, ctx.mapId);
  if (!record || here === undefined) return refuse(heroId, 'NOT_IN_DELVE');
  const { entranceId } = record;
  const target = record.levels.find(({ index }) => index === here + step);
  if (!target) return refuse(heroId, 'NO_SUCH_LEVEL', { entranceId });
  if (target.mapId !== undefined && !ctx.holdsLevel(target.mapId))
    return {
      ok: true,
      ...(record.bossDefeated
        ? leaveDelve(delves, record, { heroId, dayId: ctx.dayId })
        : freeDelve(delves, record, { heroId, reason: 'LEVEL_LOST' })),
      entered: null,
      left: entranceId,
    };
  const {
    record: entered,
    fresh,
    ...change
  } = enterDelveLevel(delves, { ...record, currentLevel: here }, { heroId, index: target.index });
  return { ok: true, ...change, entered: { record: entered, fresh }, left: null };
}

export function upwardCommandAt(
  delves: DelvesState | undefined,
  mapId: string,
): 'LEAVE_DELVE' | 'ASCEND_DELVE' | null {
  const record = openDelveAt(delves, mapId);
  if (!record) return null;
  return levelAt(record, mapId) === 0 ? 'LEAVE_DELVE' : 'ASCEND_DELVE';
}

function leave(
  delves: DelvesState,
  heroId: string,
  ctx: DelveContext,
  throughBossPortal = false,
): DelveOutcome {
  const record = openDelveAt(delves, ctx.mapId);
  if (!record) return refuse(heroId, 'NOT_IN_DELVE');
  if (throughBossPortal) {
    if (
      !record.bossDefeated ||
      !record.levels.some(({ kind, mapId }) => kind === 'boss' && mapId === ctx.mapId)
    )
      return refuse(heroId, 'BOSS_NOT_DEFEATED', { entranceId: record.entranceId });
  } else if (levelAt(record, ctx.mapId) !== 0) {
    return refuse(heroId, 'NOT_AT_ENTRANCE', { entranceId: record.entranceId });
  }
  return {
    ok: true,
    ...leaveDelve(delves, record, {
      heroId,
      dayId: ctx.dayId,
      entryPuzzleFailed: ctx.entryPuzzleFailed,
    }),
    entered: null,
    left: record.entranceId,
  };
}

export function executeDelveCommand(
  state: DelvesState | undefined,
  raw: DelveCommand,
  ctx: DelveContext,
): DelveOutcome {
  const command: DelveCommand = DELVE_COMMAND_SCHEMAS[raw.type].parse(raw);
  const delves = state ?? emptyDelves();
  switch (command.type) {
    case 'ENTER_DELVE':
      return enter(delves, command.payload, ctx);
    case 'LEAVE_DELVE':
      return leave(delves, command.payload.heroId, ctx);
    case 'EXIT_BOSS_DELVE':
      return leave(delves, command.payload.heroId, ctx, true);
    case 'DESCEND_DELVE':
      return changeLevel(delves, command.payload.heroId, ctx, 1);
    case 'ASCEND_DELVE':
      return changeLevel(delves, command.payload.heroId, ctx, -1);
    default:
      return assertNever(command);
  }
}
