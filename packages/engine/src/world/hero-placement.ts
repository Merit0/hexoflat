import type HexMapModel from '../map/models/hex-map-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { OPPOSITE_SIDE, type ExitSide } from '../boards/exits';
import { cellAt, cellIndexOf } from '../boards/board-queries';
import {
  anyFreeCell,
  arrivalCellAt,
  canEnter,
  freeCellNearExit,
  HERO_ARRIVAL,
  type CellsWithOccupancy,
} from './cell-entry';
import { inwardNeighbours, mirrorAcrossSeam } from '../boards/board-seams';
import { isLocationKey, locationRow } from '../registry/location-key';
import { MapRegistry, type LocationKey } from '../registry/world-map-registry';
import type { RandomNumberGenerator } from '../utils/random';
import { tileTransitionContract, transitionNamedBoard } from '../map/transition-contract-of';
import { freeCellNearObject } from './token-cells';
import { boardCellsWithTokens, behaviorOn } from './token-commands';

export function findEntryHex(
  map: HexMapModel | null,
  locationKey: LocationKey,
  random: RandomNumberGenerator,
  fromLocation?: LocationKey,
): IHexCoordinates | null {
  if (!map) return null;
  const board = boardCellsWithTokens(map);
  const returnTile = fromLocation
    ? map.cells.find((tile) => {
        const contract = tileTransitionContract(map, tile);
        return !!contract && transitionNamedBoard(contract) === fromLocation;
      })
    : undefined;
  const returnGate = returnTile ? behaviorOn(map, returnTile)?.hexobjectKey : undefined;
  const byReturn = returnGate ? freeCellNearObject(board, returnGate, random) : null;
  if (byReturn) return byReturn;
  const entryKey = MapRegistry.get(locationKey).entryHexobjectKey;
  const byEntry = entryKey ? freeCellNearObject(board, entryKey, random) : null;
  if (byEntry) return byEntry;
  const marker = isLocationKey(locationKey) ? locationRow(locationKey).drawing?.arrival : undefined;
  const byMarker = marker ? arrivalCellAt(board, marker, random) : null;
  return byMarker ?? freeCellNearExit(board, undefined, random) ?? anyFreeCell(board, random);
}

export function findArrivalHex(
  map: HexMapModel | null,
  arrivalSide: ExitSide | null,
  random: RandomNumberGenerator,
): IHexCoordinates | null {
  return map && arrivalSide
    ? freeCellNearExit(boardCellsWithTokens(map), arrivalSide, random)
    : null;
}

export function landingBehindExit(
  board: CellsWithOccupancy,
  gate: IHexCoordinates,
  side: ExitSide,
): IHexCoordinates | null {
  const cells = cellIndexOf(board);
  if (cellAt(cells, gate)?.mapConnector !== side) return null;
  const landing = inwardNeighbours(gate, side)
    .map((next) => cellAt(cells, next))
    .find((cell) => canEnter(cell, HERO_ARRIVAL, board) && !cell.mapConnector);
  return landing ? { ...landing.coordinates } : null;
}

export function seamArrivalHex(
  board: CellsWithOccupancy,
  exitAt: IHexCoordinates,
  exitSide: ExitSide,
): IHexCoordinates | null {
  return landingBehindExit(board, mirrorAcrossSeam(exitAt, exitSide), OPPOSITE_SIDE[exitSide]);
}
