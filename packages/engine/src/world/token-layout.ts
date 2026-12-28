import type { THexobject } from '../abstraction/hexobject-abstraction';
import { parseBoardRows } from '../boards/board-rows';
import { contentKey } from '../content/content-keys';
import type { LegendEntry, StaticBoardDrawing } from '../content/boards/schemas';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { locationRow, type LocationKey } from '../registry/location-key';
import { coordinateKey, parseCoordinateKey } from '../utils/hex-utils';
import { actorMayStandOn } from './actor-stand';
import { requireArrival } from './board-arrival';
import { arrivalCellAt } from './cell-entry';
import { DRAWN_TOKEN_KINDS } from './enabled-token-kinds';
import { croupierOf } from './game-boards';
import type { SavedStack } from './restore-placement';
import { SaveDocumentInvalidError } from './save-document-error';
import type { ServerWorld } from './server-world';
import { boardCellsWithTokens } from './token-commands';
import { drawnTokenId } from './token-ids';
import { TokenStateRefusedError } from './token-mutation';
import { TokenRegistry } from './token-registry';

const DRAWN_TOKEN_CHOICES = ['DRAWN', 'REPLACEMENT'] as const;
export type DrawnTokenChoice = (typeof DRAWN_TOKEN_CHOICES)[number];

interface DrawnToken {
  readonly at: IHexCoordinates;
  readonly drawnKind: THexobjectKey;
  readonly token: THexobject;
}

interface DrawnBoard {
  readonly map: HexMapModel;
  readonly locationKey: LocationKey;
}

function chosenToken(id: string, entry: LegendEntry, choice: DrawnTokenChoice): THexobject {
  const { hexobjectKey, overrides, replacement } = entry;
  if (choice === 'REPLACEMENT' && replacement)
    return HexObjectFactory.create(id, contentKey(replacement));
  return HexObjectFactory.create(id, contentKey(hexobjectKey), overrides);
}

export function layoutOfDrawing(
  { rows, legend }: Pick<StaticBoardDrawing, 'rows' | 'legend'>,
  boardId: string,
  choice: DrawnTokenChoice,
): DrawnToken[] {
  return parseBoardRows(rows).flatMap((symbols, rowIndex) =>
    symbols.flatMap((symbol, columnIndex) => {
      const entry = legend[symbol];
      if (!entry || entry.hexobjectKey === HEXOBJECT_KEYS.HERO) return [];
      const at = { columnIndex, rowIndex };
      const id = drawnTokenId(boardId, at);
      const drawnKind = contentKey(entry.hexobjectKey);
      return [{ at, drawnKind, token: chosenToken(id, entry, choice) }];
    }),
  );
}

function tokenLayoutOf({ map, locationKey }: DrawnBoard, choice: DrawnTokenChoice): DrawnToken[] {
  const { drawing } = locationRow(locationKey);
  return drawing ? layoutOfDrawing(drawing, map.id, choice) : [];
}

function tokensToLay(board: DrawnBoard, choice: DrawnTokenChoice): DrawnToken[] {
  return tokenLayoutOf(board, choice).filter(({ drawnKind }) => DRAWN_TOKEN_KINDS.has(drawnKind));
}

export function cellsBlockedByDrawing(board: DrawnBoard): ReadonlySet<string> {
  return new Set(
    DRAWN_TOKEN_CHOICES.flatMap((choice) => tokensToLay(board, choice))
      .filter(({ token }) => !actorMayStandOn(token, 'PLAYER'))
      .map(({ at }) => coordinateKey(at)),
  );
}

function layTokens(world: ServerWorld, choice: DrawnTokenChoice): void {
  const { map } = world;
  const croupier = croupierOf(map);
  for (const { at, token } of tokensToLay(world, choice)) {
    const placement = croupier.restoreToken(map, at, token);
    if (!('code' in placement)) continue;
    if (placement.code === 'TOKEN_STATE_REFUSED')
      throw new TokenStateRefusedError(token.id, placement.reasons);
    if (placement.code === 'TOKEN_CELL_TAKEN')
      throw new SaveDocumentInvalidError(
        map.id,
        new Error(`drawn token ${token.id} finds its cell taken`),
      );
  }
}

export function withTokensLaidOut(world: ServerWorld, choice: DrawnTokenChoice): ServerWorld {
  layTokens(world, choice);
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
  const drawn = new Set(tokenLayoutOf(board, 'DRAWN').map(({ token }) => token.id));
  return [...TokenRegistry.required(map).stacksOn(map)]
    .map(([key, stack]) => ({
      at: parseCoordinateKey(key),
      tokens: stack.filter(({ id }) => !drawn.has(id)),
    }))
    .filter(({ tokens }) => tokens.length > 0);
}
