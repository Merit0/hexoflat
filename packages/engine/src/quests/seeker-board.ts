import { z } from 'zod';
import { boardDocumentOf, boardDocumentSchema } from '../boards/board-document';
import { parseCoordinateKey } from '../boards/board-cell-map';
import { BOARD_COLUMNS, BOARD_ROWS } from '../boards/board-size';
import { drawnTokenId } from '../boards/token-ids';
import { Complexity } from '../enums/complexity';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { LOCATION_KEYS } from '../registry/location-key';
import { coordinateKey } from '../utils/hex-utils';
import type { GameBoards } from '../world/game-boards';
import { carryHero, liftHero } from '../world/hero-presence';
import { openBoard } from '../world/open-board';
import { placeToken } from '../world/token-commands';
import { seekerFieldView } from './cloned-field';
import { positionOf, type SeekerField } from './quest-state';
import type { QuestRunDoc } from './seeker-commands';

export const seekerBoardDocumentSchema = z.strictObject({
  mapId: z.string().min(1),
  locationKey: z.enum(LOCATION_KEYS),
  background: z.string().min(1),
  nextTokenSerial: z.number().int().min(1),
  board: boardDocumentSchema.refine(
    ({ width, height, cells }) =>
      width === BOARD_COLUMNS &&
      height === BOARD_ROWS &&
      Object.keys(cells).every((key) => {
        const { columnIndex, rowIndex } = parseCoordinateKey(key);
        return columnIndex < BOARD_COLUMNS && rowIndex < BOARD_ROWS;
      }),
    'SEEKER_BOARD_FRAME_INVALID',
  ),
});

export type SeekerBoardDocument = z.infer<typeof seekerBoardDocumentSchema>;

function openSeekerBoard(document: SeekerBoardDocument, seed: string, game: GameBoards) {
  return openBoard({ kind: 'VISIT', ...document, worldSeed: seed }, { game }).map;
}

export function createSeekerBoard(
  field: SeekerField,
  mapId: string,
  seed: string,
  game: GameBoards,
) {
  if (game.boardOf(mapId)) throw new Error(`SEEKER_BOARD_ID_TAKEN: ${mapId}`);
  const document = seekerBoardDocumentSchema.parse({
    mapId,
    locationKey: field.origin,
    background: field.background,
    nextTokenSerial: 1,
    board: {
      name: mapId,
      width: BOARD_COLUMNS,
      height: BOARD_ROWS,
      complexity: Complexity.NORMAL,
      fogPolicy: 'FOG',
      config: [],
      cells: Object.fromEntries(
        field.tiles.map(({ hex, terrain }) => [coordinateKey(hex), { terrain }]),
      ),
      tokens: [],
    },
  });
  if (!Object.hasOwn(document.board.cells, coordinateKey(field.exit)))
    throw new Error('SEEKER_DOOR_CELL_MISSING');
  const map = openSeekerBoard(document, seed, game);
  const door = map.tiles.find(
    ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(field.exit),
  )!;
  placeToken(
    'CROUPIER',
    map,
    door,
    HexObjectFactory.create(drawnTokenId(mapId, field.exit), HEXOBJECT_KEYS.CAMPING_ENTRANCE),
  );
  return saveSeekerBoard(document, map);
}

export function seekerBoardView(document: SeekerBoardDocument) {
  const door = document.board.tokens.find(({ key }) => key === HEXOBJECT_KEYS.CAMPING_ENTRANCE);
  if (!door) throw new Error('SEEKER_DOOR_MISSING');
  const view = seekerFieldView({
    origin: document.locationKey,
    exit: door.at,
    background: document.background,
    tiles: Object.entries(document.board.cells).map(([key, { terrain }]) => ({
      hex: parseCoordinateKey(key),
      terrain,
    })),
  });
  return { ...view, mapId: document.mapId };
}

export function loadSeekerBoard(document: SeekerBoardDocument, seed: string, game: GameBoards) {
  const view = seekerBoardView(document);
  return {
    ...view,
    tokenMap: game.boardOf(document.mapId) ?? openSeekerBoard(document, seed, game),
  };
}

export function saveSeekerBoard(
  document: SeekerBoardDocument,
  map: ReturnType<typeof openSeekerBoard>,
) {
  return { ...document, board: boardDocumentOf(map.toJSON()), nextTokenSerial: map.tokenIds!.next };
}

export function standOnQuestBoard(game: GameBoards, doc: QuestRunDoc, heroId: string) {
  const { mapId, locationKey } = doc.board;
  const at = positionOf(doc.run);
  const map = game.boardOf(mapId) ?? openSeekerBoard(doc.board, doc.run.seed, game);
  const board = { mapId, locationKey, map, heroCoordinates: at };
  carryHero(board, board, heroId, at);
  return board;
}

export function leaveQuestBoard(game: GameBoards, doc: QuestRunDoc, heroId: string) {
  const { mapId } = doc.board;
  const map = game.boardOf(mapId);
  if (!map) return;
  const { camp } = doc;
  const campMap = camp && game.boardOf(camp.mapId);
  const from = { mapId, map, heroCoordinates: positionOf(doc.run) };
  if (camp && campMap) {
    carryHero(
      from,
      { mapId: camp.mapId, map: campMap, heroCoordinates: null },
      heroId,
      camp.coordinates,
    );
  } else {
    liftHero(from, heroId);
  }
  game.unload(mapId);
}
