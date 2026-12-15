import { BOARD_COLUMNS, BOARD_ROWS } from '../boards/board-size';
import { battlefieldCenter } from '../boards/pipeline/pieces/battlefield';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import {
  AXIAL_DIRS,
  axialToOffset,
  getHexNeighbors,
  hexDistance,
  offsetToAxial,
  type Axial,
} from '../utils/hex-utils';

export const BATTLE_FRAME = { columns: BOARD_COLUMNS, rows: BOARD_ROWS } as const;
export const BATTLE_CENTRE: IHexCoordinates = battlefieldCenter({ frame: BATTLE_FRAME });

const CENTRE_AXIAL = offsetToAxial(BATTLE_CENTRE);

export function battleCentreOffset(hex: IHexCoordinates): Axial {
  const a = offsetToAxial(hex);
  return { q: a.q - CENTRE_AXIAL.q, r: a.r - CENTRE_AXIAL.r };
}

export function battleHexFromCentreOffset(offset: Axial): IHexCoordinates {
  return axialToOffset({ q: offset.q + CENTRE_AXIAL.q, r: offset.r + CENTRE_AXIAL.r });
}

export function placeInBattleFrame(
  areaCentre: IHexCoordinates,
  hex: IHexCoordinates,
): IHexCoordinates {
  const a = offsetToAxial(hex);
  const c = offsetToAxial(areaCentre);
  return battleHexFromCentreOffset({ q: a.q - c.q, r: a.r - c.r });
}

export function battleStableKey(hex: IHexCoordinates): string {
  const offset = battleCentreOffset(hex);
  return `${offset.q},${offset.r}`;
}

export function compareBattleHexes(a: IHexCoordinates, b: IHexCoordinates): number {
  return battleStableKey(a).localeCompare(battleStableKey(b));
}

export function sameHex(a: IHexCoordinates, b: IHexCoordinates): boolean {
  return a.columnIndex === b.columnIndex && a.rowIndex === b.rowIndex;
}

export function hexNeighbours(hex: IHexCoordinates): IHexCoordinates[] {
  return getHexNeighbors(hex);
}

export function battleDistance(a: IHexCoordinates, b: IHexCoordinates): number {
  return hexDistance(a, b);
}

export function isAdjacentHex(a: IHexCoordinates, b: IHexCoordinates): boolean {
  return battleDistance(a, b) === 1;
}

export function directionIndex(from: IHexCoordinates, to: IHexCoordinates): number {
  const a = offsetToAxial(from);
  const b = offsetToAxial(to);
  return AXIAL_DIRS.findIndex((d) => a.q + d.q === b.q && a.r + d.r === b.r);
}

export function hexInDirection(hex: IHexCoordinates, index: number, steps = 1): IHexCoordinates {
  const d = AXIAL_DIRS[((index % 6) + 6) % 6];
  const a = offsetToAxial(hex);
  return axialToOffset({ q: a.q + d.q * steps, r: a.r + d.r * steps });
}

export function archerArc(target: IHexCoordinates, archer: IHexCoordinates): IHexCoordinates[] {
  const around = hexNeighbours(target);
  let nearest = 0;
  around.forEach((hex, index) => {
    if (battleDistance(hex, archer) < battleDistance(around[nearest], archer)) nearest = index;
  });
  return [nearest - 1, nearest, nearest + 1].map((index) => hexInDirection(target, index));
}
