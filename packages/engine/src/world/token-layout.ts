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
import { requireArrival } from './board-arrival';
import { arrivalCellAt } from './cell-entry';
import { croupierOf } from './game-boards';
import type { SavedStack } from './restore-placement';
import { SaveDocumentInvalidError } from './save-document-error';
import type { ServerWorld } from './server-world';
import { boardCellsWithTokens } from './token-commands';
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

function tokenLayoutOf({ map, locationKey }: DrawnBoard): DrawnToken[] {
  const { drawing } = locationRow(locationKey);
  return drawing ? layoutOfDrawing(drawing, map.id) : [];
}

function layTokens(world: ServerWorld): void {
  const { map } = world;
  const croupier = croupierOf(map);
  for (const { at, token } of tokenLayoutOf(world)) {
    const placement = croupier.restoreToken(map, at, token);
    if ('code' in placement && placement.code === 'TOKEN_CELL_TAKEN')
      throw new SaveDocumentInvalidError(
        map.id,
        new Error(`drawn token ${token.id} finds its cell taken`),
      );
  }
}

export function withTokensLaidOut(world: ServerWorld): ServerWorld {
  layTokens(world);
  const { map, returnHex } = world;
  if (returnHex)
    world.returnHex = requireArrival(
      arrivalCellAt(boardCellsWithTokens(map), returnHex),
      'BOARD_ENTRY',
      world,
    );
  return world;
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
