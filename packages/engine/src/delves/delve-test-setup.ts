import { delveProfileOf } from '../content/delves';
import {
  executeDelveCommand,
  type DelveCommand,
  type DelveContext,
  type DelveOutcome,
} from './delve-commands';
import { currentLevelOf, delveEntranceId, type DelvesState } from './delve-record';

export const HERO = 'hero-1';
export const SECRET = 'server-secret';
export const NORTH = delveEntranceId('silesia', { columnIndex: 10, rowIndex: 3 });
export const WEST = delveEntranceId('silesia', { columnIndex: 8, rowIndex: 6 });
export const PROFILE = delveProfileOf('silesia-cave-north');

export function context(patch: Partial<DelveContext> = {}): DelveContext {
  return {
    dayId: 1,
    mapId: 'silesia-1',
    secret: SECRET,
    profile: PROFILE,
    holdsLevel: () => true,
    ...patch,
  };
}

export const enterAt = (entranceId: string): DelveCommand => ({
  type: 'ENTER_DELVE',
  payload: { heroId: HERO, entranceId },
});
export const LEAVE: DelveCommand = { type: 'LEAVE_DELVE', payload: { heroId: HERO } };

export function accepted(outcome: DelveOutcome) {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome;
}

export function enter(delves: DelvesState | undefined, entranceId = NORTH, patch = {}) {
  return accepted(executeDelveCommand(delves, enterAt(entranceId), context(patch)));
}

export const types = ({ events }: { events: { type: string }[] }) => events.map(({ type }) => type);

export const DESCEND: DelveCommand = { type: 'DESCEND_DELVE', payload: { heroId: HERO } };
export const ASCEND: DelveCommand = { type: 'ASCEND_DELVE', payload: { heroId: HERO } };

export function mapOf(delves: DelvesState, entranceId = NORTH): string {
  return currentLevelOf(delves.records[entranceId]).mapId;
}

export function move(delves: DelvesState, command: DelveCommand, patch = {}) {
  return accepted(
    executeDelveCommand(
      delves,
      command,
      context({ mapId: mapOf(delves), profile: null, ...patch }),
    ),
  );
}
