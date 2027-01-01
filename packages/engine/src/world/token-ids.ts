import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { cellKeySchema } from '../boards/cell-key';
import { coordinateKey } from '../utils/hex-utils';

const SLOT_SUFFIX = /#[1-9]\d*$/;

export class DrawnTokenIdError extends Error {
  override readonly name = 'DrawnTokenIdError';
  readonly code = 'DRAWN_TOKEN_ID_MALFORMED';

  constructor(reason: string) {
    super(`DRAWN_TOKEN_ID_MALFORMED: ${reason}`);
  }
}

export function drawnTokenId(boardId: string, at: IHexCoordinates, slot = 0): string {
  const origin = `${boardId}:${coordinateKey(at)}`;
  const id = slot === 0 ? origin : `${origin}#${slot}`;
  if (!isDrawnTokenIdOf(boardId, id)) throw new DrawnTokenIdError(id);
  return id;
}

export function drawnTokenIds(boardId: string, at: IHexCoordinates, instances = 1): string[] {
  if (!Number.isSafeInteger(instances) || instances < 1)
    throw new DrawnTokenIdError(`${instances} instances on ${boardId}:${coordinateKey(at)}`);
  return Array.from({ length: instances }, (_, slot) => drawnTokenId(boardId, at, slot));
}

export function isDrawnTokenIdOf(boardId: string, id: string): boolean {
  const prefix = `${boardId}:`;
  if (!id.startsWith(prefix)) return false;
  return cellKeySchema.safeParse(id.slice(prefix.length).replace(SLOT_SUFFIX, '')).success;
}

export function hoverId(at: IHexCoordinates): string {
  return drawnTokenId('hover', at);
}
