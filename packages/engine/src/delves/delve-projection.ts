import { isDelveEntranceBlocked, type DelveAccessConfig } from './delve-access';
import { DELVE_PROFILES } from '../content/delves';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import {
  currentLevelOf,
  delveCooldownEnd,
  delveEntranceId,
  delveStatus,
  openDelveAt,
  type DelveRecord,
  type DelvesState,
  type DelveStatus,
} from './delve-record';

export interface DelveLevelView {
  number: number;
  total: number;
}

export interface DelveEntranceView {
  status: DelveStatus;
  blocked?: true;
  closedUntilDay?: number;
  recommendedCapacity: number;
  inside?: true;
  fleeUntilDay?: number;
  level?: DelveLevelView;
}

export type DelvesProjection = Record<string, DelveEntranceView>;

function levelView(record: DelveRecord): DelveLevelView {
  return { number: currentLevelOf(record).index + 1, total: record.levels.length };
}

function profileIdsByEntrance(delves: DelvesState | undefined): Map<string, string> {
  return new Map([
    ...drawnDelveEntrances().map(
      ({ locationKey, hex, profileId }) => [delveEntranceId(locationKey, hex), profileId] as const,
    ),
    ...Object.values(delves?.records ?? {}).map(
      ({ entranceId, profileId }) => [entranceId, profileId] as const,
    ),
  ]);
}

export function projectDelves(
  delves: DelvesState | undefined,
  dayId: number,
  heroMapId?: string,
  delveAccess?: DelveAccessConfig,
): DelvesProjection {
  const held = heroMapId === undefined ? undefined : openDelveAt(delves, heroMapId)?.entranceId;
  return Object.fromEntries(
    [...profileIdsByEntrance(delves)].flatMap(([entranceId, profileId]) => {
      const profile = DELVE_PROFILES.find(({ id }) => id === profileId);
      if (!profile) return [];
      const status = delveStatus(delves, entranceId, dayId);
      const record = delves?.records[entranceId];
      const view: DelveEntranceView = {
        status,
        ...(isDelveEntranceBlocked(entranceId, delveAccess) ? { blocked: true } : {}),
        ...(status === 'CLOSED' ? { closedUntilDay: record?.closedUntilDay } : {}),
        recommendedCapacity: profile.recommendedCapacity,
        ...(entranceId === held && record
          ? { inside: true as const, fleeUntilDay: delveCooldownEnd(record, dayId) }
          : {}),
        ...(status === 'OPEN' && record ? { level: levelView(record) } : {}),
      };
      return [[entranceId, view]];
    }),
  );
}
