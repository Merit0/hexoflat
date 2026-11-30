import { EHexCollision } from '../../abstraction/hexobject-abstraction';
import { getPrototype } from '../../content/content-accessors';
import type { IHexCoordinates } from '../../map/interfaces/hex-tile-config-interface';
import { getHexNeighbors } from '../../utils/hex-utils';
import { parseCoordinateKey } from '../board-cell-map';
import { isFloor } from './piece-utils';
import type { BoardDraft } from './types';

function isFreeArrival(draft: BoardDraft, at: IHexCoordinates): boolean {
  const object = draft.cellMap.get(at)?.hexobject;
  return (
    isFloor(draft, at) &&
    (!object || getPrototype(object.hexobjectKey).collision !== EHexCollision.SOLID)
  );
}

export function protectedGateHexes(draft: BoardDraft, up: IHexCoordinates): IHexCoordinates[] {
  const gates = [...draft.cellMap.entries()]
    .map(([key]) => parseCoordinateKey(key))
    .filter((at) =>
      draft.trace
        .entriesAt(at)
        .some(({ stage, pieceId }) => stage === 'gates' && pieceId === 'descent'),
    );
  return [up, ...gates, ...getHexNeighbors(up).filter((at) => isFreeArrival(draft, at))];
}
