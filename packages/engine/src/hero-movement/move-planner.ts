import type HexMapModel from '../map/models/hex-map-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import { canEnter, HERO_STEP } from '../boards/board-queries';
import { boardCellsWithTokens } from '../world/token-commands';

export function isEnterableTile(map: HexMapModel, target: IHexCoordinates): boolean {
  const targetKey = coordinateKey(target);
  const tile = map.cells.find((t) => coordinateKey(t.coordinates) === targetKey);

  return canEnter(tile, HERO_STEP, boardCellsWithTokens(map));
}
