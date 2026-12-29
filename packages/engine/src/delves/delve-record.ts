import { z } from 'zod';
import { cellKeySchema } from '../boards/cell-key';
import type { DomainEvent } from '../commands/types';
import { CONTENT_VERSION } from '../content/content-version';
import { delveProfileOf, type DelveProfile } from '../content/delves';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { LOCATION_KEYS, type LocationKey } from '../registry/location-key';
import { coordinateKey, parseCoordinateKey } from '../utils/hex-utils';
import { deriveStream } from '../utils/random-seeded';
import { captureDelveGeneration, delveGenerationSchema } from './delve-generation';
import {
  buildDelveLevel,
  delveLevelSchema,
  isBuilt,
  planDelveLevels,
  type BuiltDelveLevel,
} from './delve-levels';

export const DELVE_CLOSE_REASONS = ['DEATH', 'BOSS', 'FLEE'] as const;
export type DelveCloseReason = (typeof DELVE_CLOSE_REASONS)[number];

export type DelveStatus = 'FREE' | 'OPEN' | 'CLOSED';

const count = z.number().int().nonnegative();
const entranceIdSchema = z
  .string()
  .max(64)
  .refine((id) => cellKeySchema.safeParse(id.slice(id.lastIndexOf('.') + 1)).success);

export const delveRecordSchema = z
  .strictObject({
    entranceId: entranceIdSchema,
    originTokenId: z.string().min(1).optional(),
    profileId: z.string().min(1),
    profileVersion: z.number().int().positive(),
    contentVersion: z.number().int().positive(),
    seed: z.string().min(1),
    status: z.enum(['OPEN', 'CLOSED']),
    closedUntilDay: z.number().int().positive().optional(),
    levels: z.array(delveLevelSchema),
    generation: delveGenerationSchema,
    currentLevel: count,
    bossDefeated: z.boolean(),
  })
  .refine(({ levels }) => levels.every(({ recipeVersion }) => recipeVersion !== undefined), {
    path: ['levels'],
    message: 'Each delve level needs its pinned recipe version',
  });
export type DelveRecord = z.infer<typeof delveRecordSchema>;

export const delvesStateSchema = z.strictObject({
  opened: z.record(entranceIdSchema, z.number().int().positive()),
  records: z.record(entranceIdSchema, delveRecordSchema),
});
export type DelvesState = z.infer<typeof delvesStateSchema>;

export interface DelveChange {
  delves: DelvesState;
  events: DomainEvent[];
}

export function emptyDelves(): DelvesState {
  return { opened: {}, records: {} };
}

export function delveEntranceId(locationKey: string, at: IHexCoordinates): string {
  return `${locationKey}.${coordinateKey(at)}`;
}

export function delveEntranceLocation(entranceId: string): LocationKey {
  const name = entranceId.slice(0, entranceId.lastIndexOf('.'));
  const location = LOCATION_KEYS.find((key) => key === name);
  if (!location) throw new Error(`Delve entrance ${entranceId} is on no known location`);
  return location;
}

export function delveEntranceHex(entranceId: string): IHexCoordinates {
  return parseCoordinateKey(entranceId.slice(entranceId.lastIndexOf('.') + 1));
}

export function delveSeed(
  secret: string,
  heroId: string,
  entranceId: string,
  openCounter: number,
): string {
  return deriveStream(secret, `delve:${heroId}:${entranceId}:${openCounter}`).state.seed;
}

export function delveStatus(
  delves: DelvesState | undefined,
  entranceId: string,
  dayId: number,
): DelveStatus {
  const record = delves?.records[entranceId];
  if (!record || isDue(record, dayId)) return 'FREE';
  return record.status;
}

export function openDelveAt(
  delves: DelvesState | undefined,
  mapId: string,
): DelveRecord | undefined {
  return Object.values(delves?.records ?? {}).find(
    (record) => record.status === 'OPEN' && record.levels.some((level) => level.mapId === mapId),
  );
}

export function openDelveLevels(delves: DelvesState | undefined): Record<string, string[]> {
  return Object.fromEntries(
    Object.values(delves?.records ?? {})
      .filter(({ status }) => status === 'OPEN')
      .map((record) => [record.entranceId, mapIdsOf(record)]),
  );
}

export function releasedLevels(events: readonly DomainEvent[]): string[] {
  return events
    .filter(({ type }) => type === 'DELVE_CLOSED' || type === 'DELVE_FREED')
    .flatMap(({ payload }) => (payload as { mapIds: string[] }).mapIds);
}

export function currentLevelOf(record: DelveRecord): BuiltDelveLevel {
  const level = record.levels.find(({ index }) => index === record.currentLevel);
  if (!level || !isBuilt(level))
    throw new Error(`Delve ${record.entranceId} has no built level ${record.currentLevel}`);
  return level;
}

function isDue(record: DelveRecord, dayId: number): boolean {
  return record.status === 'CLOSED' && dayId >= (record.closedUntilDay ?? 0);
}

function without(delves: DelvesState, entranceId: string): DelvesState {
  const records = { ...delves.records };
  delete records[entranceId];
  return { ...delves, records };
}

export function withoutClosedDelve(delves: DelvesState, entranceId: string): DelvesState {
  return delves.records[entranceId]?.status === 'CLOSED' ? without(delves, entranceId) : delves;
}

function mapIdsOf(record: DelveRecord): string[] {
  return record.levels.filter(isBuilt).map(({ mapId }) => mapId);
}

export function openDelve(
  delves: DelvesState,
  input: {
    heroId: string;
    entranceId: string;
    originTokenId?: string;
    secret: string;
    profile: DelveProfile;
  },
): DelveChange & { record: DelveRecord } {
  const { heroId, entranceId, originTokenId, secret, profile } = input;
  const openCounter = (delves.opened[entranceId] ?? 0) + 1;
  const seed = delveSeed(secret, heroId, entranceId, openCounter);
  const generation = captureDelveGeneration(profile);
  const planned: DelveRecord = {
    entranceId,
    ...(originTokenId ? { originTokenId } : {}),
    profileId: profile.id,
    profileVersion: profile.version,
    contentVersion: CONTENT_VERSION,
    seed,
    status: 'OPEN',
    generation,
    levels: planDelveLevels(profile, seed).map((level) => ({
      ...level,
      recipeVersion: generation.boards[level.kind].recipe.version,
    })),
    currentLevel: 0,
    bossDefeated: false,
  };
  const { record, events } = buildDelveLevel(planned, {
    heroId,
    openCounter,
    index: 0,
  });
  return {
    record,
    delves: {
      opened: { ...delves.opened, [entranceId]: openCounter },
      records: { ...delves.records, [entranceId]: record },
    },
    events: [
      {
        type: 'DELVE_OPENED',
        payload: { heroId, entranceId, profileId: profile.id, mapIds: mapIdsOf(record) },
      },
      ...events,
    ],
  };
}

export function enterDelveLevel(
  delves: DelvesState,
  record: DelveRecord,
  input: { heroId: string; index: number },
): DelveChange & { record: DelveRecord; fresh: boolean } {
  const { heroId, index } = input;
  const { entranceId, currentLevel: from } = record;
  const target = record.levels.find((level) => level.index === index);
  const fresh = !!target && !isBuilt(target);
  const built = fresh
    ? buildDelveLevel(record, { heroId, openCounter: delves.opened[entranceId], index })
    : { record, events: [] };
  const entered: DelveRecord = { ...built.record, currentLevel: index };
  return {
    record: entered,
    fresh,
    delves: { ...delves, records: { ...delves.records, [entranceId]: entered } },
    events: [
      ...built.events,
      { type: 'DELVE_LEVEL_ENTERED', payload: { heroId, entranceId, from, to: index } },
    ],
  };
}

export function delveCooldownEnd(record: DelveRecord, dayId: number): number {
  return dayId + delveProfileOf(record.profileId).cooldownDays;
}

export function closeDelve(
  delves: DelvesState,
  record: DelveRecord,
  input: { heroId: string; dayId: number; reason: DelveCloseReason },
): DelveChange {
  const { heroId, dayId, reason } = input;
  const { entranceId } = record;
  const closedUntilDay = delveCooldownEnd(record, dayId);
  const closed: DelveRecord = { ...record, status: 'CLOSED', closedUntilDay, levels: [] };
  return {
    delves: { ...delves, records: { ...delves.records, [entranceId]: closed } },
    events: [
      {
        type: 'DELVE_CLOSED',
        payload: { heroId, entranceId, reason, closedUntilDay, mapIds: mapIdsOf(record) },
      },
    ],
  };
}

export function freeDelve(
  delves: DelvesState,
  record: DelveRecord,
  input: { heroId: string; reason: 'LEFT' | 'COOLDOWN' | 'LEVEL_LOST' },
): DelveChange {
  const { entranceId } = record;
  return {
    delves: without(delves, entranceId),
    events: [
      {
        type: 'DELVE_FREED',
        payload: { ...input, entranceId, mapIds: mapIdsOf(record) },
      },
    ],
  };
}

export function leaveDelve(
  delves: DelvesState,
  record: DelveRecord,
  input: { heroId: string; dayId: number },
): DelveChange {
  if (record.bossDefeated) return closeDelve(delves, record, { ...input, reason: 'BOSS' });
  return freeDelve(delves, record, { heroId: input.heroId, reason: 'LEFT' });
}

export function freeDueDelves(
  delves: DelvesState,
  input: { heroId: string; dayId: number },
): DelveChange {
  return Object.values(delves.records)
    .filter((record) => isDue(record, input.dayId))
    .reduce<DelveChange>(
      (change, record) => {
        const freed = freeDelve(change.delves, record, {
          heroId: input.heroId,
          reason: 'COOLDOWN',
        });
        return { delves: freed.delves, events: [...change.events, ...freed.events] };
      },
      { delves, events: [] },
    );
}
