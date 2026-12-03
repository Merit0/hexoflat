import { NoArrivalError } from '@hexoflat/engine';

export function noArrivalLine(error: unknown): string | null {
  if (!(error instanceof NoArrivalError)) return null;
  return `${error.code} step=${error.step} board=${error.locationKey} map=${error.mapId}`;
}
