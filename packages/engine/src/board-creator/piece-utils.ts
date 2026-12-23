import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { SeededRandom } from '../utils/random-seeded';
import { isTerrainPassable } from '../boards/terrain';
import { coordinateKey } from '../utils/hex-utils';
import type { BoardPlan } from './board-plan';

export function intBetween(min: number, max: number, rng: SeededRandom): number {
  return min + Math.floor(rng() * (max - min + 1));
}

export function shuffled<T>(items: readonly T[], rng: SeededRandom): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function inFrame({ frame }: Pick<BoardPlan, 'frame'>, coord: IHexCoordinates): boolean {
  return (
    coord.columnIndex >= 0 &&
    coord.rowIndex >= 0 &&
    coord.columnIndex < frame.columns &&
    coord.rowIndex < frame.rows
  );
}

export function isOpenGround(plan: BoardPlan, coord: IHexCoordinates): boolean {
  const cell = plan.cellMap.get(coord);
  return (
    !!cell?.exists && !plan.border.has(coordinateKey(coord)) && isTerrainPassable(cell.cellType)
  );
}
