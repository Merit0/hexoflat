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
import { boardOwnerOf, type BoardOwner } from './board-owner';
import { presenceOn } from './board-arrival';
import { HOME_LOCATION } from './enter-rule';
import type HexMapModel from '../map/models/hex-map-model';
import type { ServerWorld } from './server-world';
import type { WorldFinders } from './world-finders';

export interface JourneyFrame {
  board: LocationKey;
  mapId: string | null;
  cell: IHexCoordinates | null;
  owner: BoardOwner;
}

export type Journey = readonly [JourneyFrame & { board: CampLocationKey }, ...JourneyFrame[]];

export type JourneyState = Pick<ProgressState, 'presence' | 'delves' | 'returnPair'>;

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
    owner: boardOwnerOf(null, board),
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

export function journeyOf(state: JourneyState): Journey {
  const { presence } = state;
  const home = { ...frameOf(HOME_LOCATION, null, null), board: HOME_LOCATION };
  if (!presence) return [home];
  const { locationKey, mapId, coordinates: cell } = presence;
  if (isCampLocation(locationKey))
    return [{ ...frameOf(locationKey, mapId, cell), board: locationKey }];
  return [home, ...framesTo(state, { locationKey, mapId, cell })];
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

export function boardAt(finders: WorldFinders, frame: JourneyFrame): ServerWorld | null {
  const held = frame.mapId ? finders.loadById(frame.mapId) : finders.loadStored(frame.board);
  if (held) return held;
  return isSurfaceLocation(frame.board) ? finders.create(frame.board) : null;
}

export interface DepartedBoard {
  map: Pick<HexMapModel, 'id'>;
  owner: BoardOwner;
}

function heldBy(state: JourneyState): Set<string> {
  return new Set([
    ...journeyOf(state).flatMap(({ mapId }) => (mapId ? [mapId] : [])),
    ...Object.values(openDelveLevels(state.delves)).flat(),
    ...(state.returnPair ? [state.returnPair.origin.mapId] : []),
  ]);
}

export function closedVisitBoards(
  released: readonly string[],
  departed: DepartedBoard | null,
  after: JourneyState,
): string[] {
  const dropped =
    departed?.owner === 'VISIT' && !heldBy(after).has(departed.map.id) ? [departed.map.id] : [];
  return [...new Set([...released, ...dropped])];
}
