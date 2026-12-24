import type { THexobject } from '../abstraction/hexobject-abstraction';
import { BoardDocumentError } from '../boards/board-document';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { coordinateKey } from '../utils/hex-utils';
import { croupierOf } from './game-boards';
import type { TokenLevel } from './croupier';

export interface SavedStack {
  readonly at: IHexCoordinates;
  readonly level: TokenLevel;
  readonly tokens: readonly THexobject[];
}

export function restoreStacks(
  map: HexMapModel,
  stacks: readonly SavedStack[],
  onMissingCell: (reason: string) => void,
): void {
  for (const { at, level, tokens } of stacks) {
    const tile = map.tileAt(at);
    if (!tile) {
      onMissingCell(`tokens of cell ${coordinateKey(at)}: not drawn`);
      continue;
    }
    for (const token of tokens) {
      const placement = croupierOf(map).restoreToken(map, tile.coordinates, token, level);
      if (placement.kind === 'REFUSED')
        throw new BoardDocumentError(`token ${token.id} was refused on ${coordinateKey(at)}`);
    }
  }
}
