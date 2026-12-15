import type { ProgressState } from '../aggregates/progress-state';
import {
  delveEntranceHex,
  delveEntranceLocation,
  openDelveAt,
  openDelveLevels,
  type DelveRecord,
} from '../delves/delve-record';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import {
  isCampLocation,
  isDelveLocation,
  isSurfaceLocation,
  type CampLocationKey,
  type LocationKey,
} from '../registry/location-key';
import { boardOwnerOf, isSeekerBoardId, type BoardOwner } from './board-owner';
import { presenceOn } from './board-arrival';
import { HOME_LOCATION } from './enter-rule';
import type { ServerWorld } from './server-world';
import type { WorldFinders } from './world-leave';

export interface JourneyFrame {
  board: LocationKey;
  mapId: string | null;
  cell: IHexCoordinates | null;
  owner: BoardOwner;
}

export type Journey = readonly [JourneyFrame & { board: CampLocationKey }, ...JourneyFrame[]];

export type JourneyState = Pick<ProgressState, 'presence' | 'delves' | 'portal'>;

interface Place {
  locationKey: LocationKey;
  mapId: string;
  cell: IHexCoordinates;
}

function frameOf(board: LocationKey, mapId: string | null, cell: IHexCoordinates | null) {
  return {
    board,
    mapId,
    cell: cell ? { ...cell } : null,
    owner: mapId && isSeekerBoardId(mapId) ? 'VISIT' : boardOwnerOf(null, board),
  };
}

function visitBelow(record: DelveRecord, place: Place): JourneyFrame[] {
  const here = record.levels.find(({ mapId }) => mapId === place.mapId)?.index ?? 0;
  const levels = record.levels
    .filter(({ index, mapId }) => mapId !== undefined && index < here)
    .sort((a, b) => a.index - b.index)
    .map(({ mapId }) => frameOf(place.locationKey, mapId!, null));
  return [
    frameOf(delveEntranceLocation(record.entranceId), null, delveEntranceHex(record.entranceId)),
    ...levels,
  ];
}

function framesTo(state: JourneyState, place: Place): JourneyFrame[] {
  const frame = frameOf(place.locationKey, place.mapId, place.cell);
  if (!isDelveLocation(place.locationKey)) return [frame];
  const record = openDelveAt(state.delves, place.mapId);
  return record ? [...visitBelow(record, place), frame] : [frame];
}

function portalOrigin({ portal }: JourneyState): Place | null {
  if (!portal) return null;
  const { originLocationKey, originMapId, originHex } = portal;
  return { locationKey: originLocationKey, mapId: originMapId, cell: originHex };
}

export function journeyOf(state: JourneyState): Journey {
  const { presence, portal } = state;
  const home = { ...frameOf(HOME_LOCATION, null, portal?.campHex ?? null), board: HOME_LOCATION };
  if (!presence) return [home];
  const here: Place = {
    locationKey: presence.locationKey,
    mapId: presence.mapId,
    cell: presence.coordinates,
  };
  const { locationKey } = here;
  if (!isCampLocation(locationKey) || isSeekerBoardId(here.mapId))
    return [home, ...framesTo(state, here)];
  const origin = portalOrigin(state);
  if (!origin || isCampLocation(origin.locationKey))
    return [{ ...frameOf(locationKey, here.mapId, here.cell), board: locationKey }];
  return [home, ...framesTo(state, origin), frameOf(here.locationKey, here.mapId, here.cell)];
}

export function heroJourneyOf(state: JourneyState, world: ServerWorld): Journey {
  return journeyOf(state.presence ? { ...state, presence: presenceOn(world) } : state);
}

export function journeyTop(journey: Journey): JourneyFrame {
  return journey[journey.length - 1];
}

export function homeOf(journey: Journey): Journey[0] {
  return journey[0];
}

export function visitExitOf(journey: Journey): JourneyFrame | null {
  const first = journey.findIndex(({ owner }) => owner === 'VISIT');
  return first > 0 ? journey[first - 1] : null;
}

export function levelUpOf(journey: Journey): JourneyFrame | null {
  const below = journey[journey.length - 2];
  return journeyTop(journey).owner === 'VISIT' && below?.owner === 'VISIT' ? below : null;
}

export function portalTargetOf(journey: Journey): JourneyFrame {
  const inCamp = journey.length > 1 && isCampLocation(journeyTop(journey).board);
  return inCamp ? journey[journey.length - 2] : homeOf(journey);
}

export function boardAt(finders: WorldFinders, frame: JourneyFrame): ServerWorld | null {
  const held = frame.mapId ? finders.loadById(frame.mapId) : finders.loadStored(frame.board);
  if (held) return held;
  return isSurfaceLocation(frame.board) ? finders.create(frame.board) : null;
}

export interface DepartedBoard {
  mapId: string;
  owner: BoardOwner;
}

function heldBy(state: JourneyState): Set<string> {
  return new Set([
    ...journeyOf(state).flatMap(({ mapId }) => (mapId ? [mapId] : [])),
    ...Object.values(openDelveLevels(state.delves)).flat(),
  ]);
}

export function closedVisitBoards(
  released: readonly string[],
  departed: DepartedBoard | null,
  after: JourneyState,
): string[] {
  const dropped =
    departed?.owner === 'VISIT' && !heldBy(after).has(departed.mapId) ? [departed.mapId] : [];
  return [...new Set([...released, ...dropped])];
}
