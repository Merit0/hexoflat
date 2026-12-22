import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { assertNever } from '../utils/assert-never';
import { coordinateKey } from '../utils/hex-utils';
import { boardIdSchema, type BoardId } from './board-id';
import { mirrorAcrossSeam, type BoardSize } from './board-seams';
import { BOARD_COLUMNS, BOARD_ROWS } from './board-size';
import { EXIT_SIDES, OPPOSITE_SIDE, type ExitSide } from './exits';
import { TERRAIN_IDS } from './terrain';

export type BoardInvalidCode =
  | 'BOARD_ID_INVALID'
  | 'CELL_COORDINATES_INVALID'
  | 'CELL_DUPLICATE'
  | 'CELL_TYPE_UNKNOWN'
  | 'CONNECTOR_UNKNOWN'
  | 'CONNECTOR_NOT_OUTERMOST'
  | 'CONNECTOR_BOARD_MISSING'
  | 'CONNECTOR_CELL_MISSING';

export class BoardInvalidError extends Error {
  override readonly name = 'BoardInvalidError';

  constructor(
    readonly code: BoardInvalidCode,
    readonly boardId: string,
    detail: string,
  ) {
    super(`${code}: board "${boardId}" ${detail}`);
  }
}

interface StructuralCell {
  readonly coordinates: IHexCoordinates;
  readonly cellType: string;
  readonly mapConnector?: string;
}

interface ConnectedBoard {
  readonly id: string;
  readonly mapId: string;
  readonly cells: readonly { coordinates: IHexCoordinates; mapConnector?: ExitSide }[];
}

export interface NeighbourBoard {
  readonly id: string;
  readonly size: BoardSize;
  connectorAt(at: IHexCoordinates): ExitSide | undefined;
}

const KNOWN_CELL_TYPES: ReadonlySet<string> = new Set(TERRAIN_IDS);
const KNOWN_CONNECTORS: ReadonlySet<string> = new Set(EXIT_SIDES);

export function requireBoardId(raw: string): BoardId {
  const parsed = boardIdSchema.safeParse(raw);
  if (!parsed.success) throw new BoardInvalidError('BOARD_ID_INVALID', String(raw), 'has no id');
  return parsed.data;
}

function isExitSide(connector: string | undefined): connector is ExitSide {
  return connector !== undefined && KNOWN_CONNECTORS.has(connector);
}

function isIndexBelow(limit: number, index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < limit;
}

function isOnGrid({ columnIndex, rowIndex }: IHexCoordinates): boolean {
  return isIndexBelow(BOARD_COLUMNS, columnIndex) && isIndexBelow(BOARD_ROWS, rowIndex);
}

function liesBeyond(at: IHexCoordinates, side: ExitSide, other: IHexCoordinates): boolean {
  switch (side) {
    case 'N':
      return other.columnIndex === at.columnIndex && other.rowIndex < at.rowIndex;
    case 'S':
      return other.columnIndex === at.columnIndex && other.rowIndex > at.rowIndex;
    case 'W':
      return other.rowIndex === at.rowIndex && other.columnIndex < at.columnIndex;
    case 'E':
      return other.rowIndex === at.rowIndex && other.columnIndex > at.columnIndex;
    default:
      return assertNever(side);
  }
}

function assertConnectorsOutermost(boardId: string, cells: readonly StructuralCell[]): void {
  for (const { coordinates, mapConnector } of cells) {
    if (!isExitSide(mapConnector)) continue;
    const outer = cells.find((cell) => liesBeyond(coordinates, mapConnector, cell.coordinates));
    if (outer)
      throw new BoardInvalidError(
        'CONNECTOR_NOT_OUTERMOST',
        boardId,
        `connector ${mapConnector} at ${coordinateKey(coordinates)} has cell ${coordinateKey(outer.coordinates)} beyond it`,
      );
  }
}

export function assertBoardCells(boardId: string, cells: readonly StructuralCell[]): void {
  const taken = new Set<string>();
  for (const { coordinates, cellType, mapConnector } of cells) {
    const at = coordinateKey(coordinates);
    if (!isOnGrid(coordinates))
      throw new BoardInvalidError('CELL_COORDINATES_INVALID', boardId, `has a cell at ${at}`);
    if (taken.has(at))
      throw new BoardInvalidError('CELL_DUPLICATE', boardId, `has two cells at ${at}`);
    if (!KNOWN_CELL_TYPES.has(cellType))
      throw new BoardInvalidError('CELL_TYPE_UNKNOWN', boardId, `cell ${at} is "${cellType}"`);
    if (mapConnector !== undefined && !isExitSide(mapConnector))
      throw new BoardInvalidError('CONNECTOR_UNKNOWN', boardId, `cell ${at}: "${mapConnector}"`);
    taken.add(at);
  }
  assertConnectorsOutermost(boardId, cells);
}

export function assertConnectorTargets(
  board: ConnectedBoard,
  neighbourOf: (mapId: string, side: ExitSide) => NeighbourBoard | null,
): void {
  for (const { coordinates, mapConnector } of board.cells) {
    if (!mapConnector) continue;
    const from = `connector ${mapConnector} at ${coordinateKey(coordinates)}`;
    const target = neighbourOf(board.mapId, mapConnector);
    if (!target)
      throw new BoardInvalidError('CONNECTOR_BOARD_MISSING', board.id, `${from} leads to no board`);
    const landing = mirrorAcrossSeam(coordinates, mapConnector, target.size);
    if (target.connectorAt(landing) !== OPPOSITE_SIDE[mapConnector])
      throw new BoardInvalidError(
        'CONNECTOR_CELL_MISSING',
        board.id,
        `${from} has no connector at ${coordinateKey(landing)} of "${target.id}"`,
      );
  }
}
