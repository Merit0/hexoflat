import { createDrawnCells } from '../../board-creator/drawn-cells';
import type { BoardCellMap } from '../../board-creator/board-cell-map';
import { BOARD_COLUMNS, BOARD_ROWS } from '../../boards/board-size';
import { assertConnectorTargets, type NeighbourBoard } from '../../boards/board-structure';
import type { ExitSide } from '../../boards/exits';
import { atlasNeighbour } from './atlas';
import type HexMapModel from '../../map/models/hex-map-model';
import { locationRow, type LocationKey } from '../../registry/location-key';

const drawnCells = new Map<LocationKey, BoardCellMap>();

function drawnCellsOf(key: LocationKey): BoardCellMap | null {
  const held = drawnCells.get(key);
  if (held) return held;
  const { drawing } = locationRow(key);
  if (!drawing) return null;
  const cells = createDrawnCells(drawing.rows);
  drawnCells.set(key, cells);
  return cells;
}

function catalogueNeighbour(mapId: string, side: ExitSide): NeighbourBoard | null {
  const id = atlasNeighbour(mapId, side);
  const cells = id && drawnCellsOf(id);
  if (!id || !cells) return null;
  return {
    id,
    size: { width: BOARD_COLUMNS, height: BOARD_ROWS },
    connectorAt: (at) => cells.get(at)?.mapConnector,
  };
}

export function assertCatalogueConnectors(map: HexMapModel): void {
  assertConnectorTargets(map, catalogueNeighbour);
}
