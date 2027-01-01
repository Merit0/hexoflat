import { BoardDocumentError } from '../boards/board-document';
import type HexMapModel from '../map/models/hex-map-model';
import { coordinateKey, parseCoordinateKey } from '../utils/hex-utils';
import type { DrawnTokenChange } from './drawn-token-changes';
import { explorerOf } from './game-boards';
import type { SavedStack } from './restore-placement';

export interface SavedBoard {
  readonly document: unknown;
  readonly stacks: readonly SavedStack[];
  readonly explored: readonly string[];
  readonly drawnChanges: readonly DrawnTokenChange[];
}

export function refuseMissingCell(reason: string): never {
  throw new BoardDocumentError(reason);
}

export function restoreExplored(
  map: HexMapModel,
  explored: readonly string[],
  onMissingCell: (reason: string) => void,
): void {
  const drawn = new Set(map.cells.map(({ coordinates }) => coordinateKey(coordinates)));
  for (const at of explored) if (!drawn.has(at)) onMissingCell(`explored cell ${at}: not drawn`);
  explorerOf(map).reveal(explored.filter((at) => drawn.has(at)).map(parseCoordinateKey), 'save');
}
