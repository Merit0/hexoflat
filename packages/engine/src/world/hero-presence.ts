import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';

export interface HeroBoard {
  mapId: string;
  map: HexMapModel;
  heroCoordinates: IHexCoordinates | null;
}

export function heroCellOf(board: HeroBoard): IHexCoordinates | null {
  return board.heroCoordinates && { ...board.heroCoordinates };
}

export function returnHexOf(board: HeroBoard): IHexCoordinates | null {
  return heroCellOf(board);
}

export function standHeroAt(board: HeroBoard, at: IHexCoordinates | null): void {
  if (at) board.heroCoordinates = { ...at };
}

export function stepHero(board: HeroBoard, to: IHexCoordinates): void {
  board.heroCoordinates = { ...to };
}

export function carryHero(to: HeroBoard, at: IHexCoordinates): void {
  to.heroCoordinates = { ...at };
}
