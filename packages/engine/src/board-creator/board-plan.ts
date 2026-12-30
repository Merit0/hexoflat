import type { ZodType } from 'zod';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { SeededRandom } from '../utils/random-seeded';
import type { BoardCellMap } from './board-cell-map';
import type { BoardTrace } from './board-trace';

export interface BoardRegion {
  id: string;
  role: string;
  cells: IHexCoordinates[];
}

export interface RegionLink {
  from: string;
  to: string;
}

export interface BoardPlan {
  readonly frame: { readonly columns: number; readonly rows: number };
  readonly cellMap: BoardCellMap;
  readonly border: Set<string>;
  readonly regions: BoardRegion[];
  readonly links: RegionLink[];
  readonly trace: BoardTrace;
  drawnRows?: string[][];
  doorway?: IHexCoordinates;
}

export interface CellPieceContext {
  readonly seed: string;
  readonly rng: SeededRandom;
}

export type ShapeRejectionCode =
  | 'TOO_FEW_REGIONS'
  | 'REGION_TOO_SMALL'
  | 'DISCONNECTED_FLOOR'
  | 'OCCUPIED_CORNER'
  | 'UNLINKED_REGIONS_TOUCH'
  | 'REQUIRED_RULE_SHORT'
  | 'DRAWING_OUTSIDE_FRAME';

export type ShapeResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: ShapeRejectionCode; readonly reason: string };

export interface CellPiece<TParams> {
  readonly id: string;
  readonly schema: ZodType<TParams>;
  readonly tableRule: string;
  run(plan: BoardPlan, params: TParams, ctx: CellPieceContext): ShapeResult | void;
}
