import { DELVE_PROFILES } from '../content/delves';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import { delveEntranceId, delveStatus, type DelvesState, type DelveStatus } from './delve-record';

export interface DelveEntranceView {
  status: DelveStatus;
  closedUntilDay?: number;
  recommendedCapacity: number;
}

export type DelvesProjection = Record<string, DelveEntranceView>;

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

export function projectDelves(delves: DelvesState | undefined, dayId: number): DelvesProjection {
  return Object.fromEntries(
    [...profileIdsByEntrance(delves)].flatMap(([entranceId, profileId]) => {
      const profile = DELVE_PROFILES.find(({ id }) => id === profileId);
      if (!profile) return [];
      const status = delveStatus(delves, entranceId, dayId);
      const closedUntilDay = delves?.records[entranceId]?.closedUntilDay;
      const view: DelveEntranceView = {
        status,
        ...(status === 'CLOSED' ? { closedUntilDay } : {}),
        recommendedCapacity: profile.recommendedCapacity,
      };
      return [[entranceId, view]];
    }),
  );
}
