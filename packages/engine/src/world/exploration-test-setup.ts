import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { coordinateKey } from '../utils/hex-utils';
import { Exploration } from './exploration';
import { explorerOf, GameBoards } from './game-boards';

export function isExplored(map: HexMapModel, at: IHexCoordinates): boolean {
  return explorerOf(map).isExplored(at);
}

export function exploredKeysOf(map: HexMapModel): Set<string> {
  return new Set(explorerOf(map).exploredKeys());
}

export function exploreCells(map: HexMapModel, ...cells: IHexCoordinates[]): void {
  explorerOf(map).reveal(cells, 'save');
}

export function exploreBoard(map: HexMapModel): void {
  exploreCells(map, ...map.cells.map(({ coordinates }) => coordinates));
}

export function hideCells(map: HexMapModel, ...hidden: IHexCoordinates[]): void {
  const covered = new Set(hidden.map(coordinateKey));
  const { tokens, exploration } = GameBoards.ofBoard(map);
  const rebuilt = new Exploration(tokens);
  const kept = map.cells
    .map(({ coordinates }) => coordinates)
    .filter((at) => isExplored(map, at) && !covered.has(coordinateKey(at)));
  rebuilt.of(map).reveal(kept, 'save');
  exploration.takeOver(map, rebuilt);
}

export function hideBoard(map: HexMapModel): void {
  hideCells(map, ...map.cells.map(({ coordinates }) => coordinates));
}
