import type { THexobject } from '../abstraction/hexobject-abstraction';
import { parseBoardRows } from '../boards/board-rows';
import { contentKey } from '../content/content-keys';
import type { StaticBoardDrawing } from '../content/boards/schemas';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { locationRow, type LocationKey } from '../registry/location-key';
import { parseCoordinateKey } from '../utils/hex-utils';
import type { SavedStack } from './restore-placement';
import { drawnTokenId } from './token-ids';
import { TokenRegistry } from './token-registry';

interface DrawnToken {
  readonly at: IHexCoordinates;
  readonly token: THexobject;
}

interface DrawnBoard {
  readonly map: HexMapModel;
  readonly locationKey: LocationKey;
}

export function layoutOfDrawing(
  { rows, legend }: Pick<StaticBoardDrawing, 'rows' | 'legend'>,
  boardId: string,
): DrawnToken[] {
  return parseBoardRows(rows).flatMap((symbols, rowIndex) =>
    symbols.flatMap((symbol, columnIndex) => {
      const entry = legend[symbol];
      if (!entry || entry.hexobjectKey === HEXOBJECT_KEYS.HERO) return [];
      const at = { columnIndex, rowIndex };
      const id = drawnTokenId(boardId, at);
      const kind = contentKey(entry.hexobjectKey);
      return [{ at, token: HexObjectFactory.create(id, kind, entry.overrides) }];
    }),
  );
}

export function tokenLayoutOf({ map, locationKey }: DrawnBoard): DrawnToken[] {
  const { drawing } = locationRow(locationKey);
  return drawing ? layoutOfDrawing(drawing, map.id) : [];
}

export function stacksToSave(board: DrawnBoard): SavedStack[] {
  const { map } = board;
  const drawn = new Set(tokenLayoutOf(board).map(({ token }) => token.id));
  return [...TokenRegistry.required(map).stacksOn(map)]
    .map(([key, stack]) => ({
      at: parseCoordinateKey(key),
      tokens: stack.filter(({ id }) => !drawn.has(id)),
    }))
    .filter(({ tokens }) => tokens.length > 0);
}
