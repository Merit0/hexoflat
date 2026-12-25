import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { boardKeepsFog, type FogBoard } from './board-fog';
import type { ClientEngagement, Engagement } from '../squads/engagement';
import type { BoardDescriptor } from '../boards/board-descriptors';
import type { ClientCellView, ClientTokenView, ServerWorld, WorldReach } from './server-world';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { CONTENT_VERSION } from '../content/content-version';
import { toolsOf } from '../tools/hero-tools';
import {
  interactionOptions,
  slotTokensOf,
  type HandItems,
} from '../token-interaction/interaction-options';
import { coordinateKey } from '../utils/hex-utils';
import { explorerOf } from './game-boards';
import { isHeroToken } from './hero-presence';
import { tokensOnBoard } from './token-commands';
import { TokenRegistry } from './token-registry';
import { worldDropContext } from './server-world';

export type ProjectedBoard = 'FOGGED' | 'UNFOGGED';

export type BoardView = 'PLAYER' | 'DEV_WHOLE_BOARD';

export class InvalidClientCellError extends Error {
  readonly code = 'INVALID_CLIENT_CELL';

  constructor(boardId: string, field: 'background') {
    super(`Board ${boardId} has a client cell without ${field}`);
    this.name = 'InvalidClientCellError';
  }
}

export function projectedBoardOf(board: FogBoard, view: BoardView): ProjectedBoard {
  return boardKeepsFog(board) && view === 'PLAYER' ? 'FOGGED' : 'UNFOGGED';
}

export function projectEngagementForClient(engagement: Engagement | null): ClientEngagement | null {
  if (!engagement) return null;
  const { ambush, heroAt, heroIds, startItems } = engagement;
  return {
    ambush,
    heroAt: { ...heroAt },
    heroIds: [...heroIds],
    startItems: structuredClone(startItems),
  };
}

function projectDescriptorForClient(descriptor: BoardDescriptor | null) {
  if (descriptor?.kind !== 'RECIPE') return structuredClone(descriptor);
  const { kind, recipeId, version, attempt, params } = descriptor;
  return {
    kind,
    recipeId,
    version,
    params: params.tier === undefined ? {} : { tier: params.tier },
    attempt,
  };
}

function projectRevealedCell(
  boardId: string,
  tile: HexTileModel,
  background: string,
): Extract<ClientCellView, { kind: 'revealed' }> {
  if (!background) throw new InvalidClientCellError(boardId, 'background');
  return {
    kind: 'revealed',
    coordinates: { ...tile.coordinates },
    cellType: tile.cellType,
    mapConnector: tile.mapConnector ?? null,
    background,
  };
}

export function revealedCellsOf(
  world: ServerWorld,
  cells: readonly IHexCoordinates[],
  view: BoardView,
) {
  if (projectedBoardOf(world, view) !== 'FOGGED') return [];
  const { map, background } = world;
  const revealed = new Set(cells.map(coordinateKey));
  return map.cells
    .filter(({ coordinates }) => revealed.has(coordinateKey(coordinates)))
    .map((tile) => projectRevealedCell(map.id, tile, background));
}

function isCellShown(map: HexMapModel, at: IHexCoordinates, board: ProjectedBoard): boolean {
  return board === 'UNFOGGED' || explorerOf(map).isExplored(at);
}

export function visibleTokensOf(
  map: HexMapModel,
  board: ProjectedBoard,
): Omit<ClientTokenView, 'options'>[] {
  const registry = TokenRegistry.required(map);
  return map.cells
    .filter(({ coordinates }) => isCellShown(map, coordinates, board))
    .flatMap(({ coordinates }) =>
      registry
        .stackAt(map, coordinates)
        .filter(({ concealed }) => !concealed)
        .map(({ id, hexobjectKey }) => ({
          id,
          kind: hexobjectKey,
          coordinates: { ...coordinates },
        })),
    );
}

export function projectWorldForClient(world: ServerWorld, view: BoardView) {
  const { map, background, questEntrances } = world;
  const board = projectedBoardOf(world, view);
  const actor = tokensOnBoard(map).find(isHeroToken);
  const cells = map.cells.map((tile): ClientCellView => {
    if (isCellShown(map, tile.coordinates, board))
      return projectRevealedCell(map.id, tile, background);
    return { kind: 'hidden', coordinates: { ...tile.coordinates } };
  });
  return {
    boardId: map.id,
    cells,
    tokens: visibleTokensOf(map, board),
    tools: actor ? toolsOf(actor.id) : [],
    contentVersion: CONTENT_VERSION,
    locationKey: world.locationKey,
    descriptor: projectDescriptorForClient(world.descriptor),
    dropContext: worldDropContext(world),
    engagement: projectEngagementForClient(world.engagement),
    ...(questEntrances && Object.keys(questEntrances).length
      ? { questEntrances: { ...questEntrances } }
      : {}),
  };
}

const BARE_HANDS: HandItems = { weapon: null, shield: null };

export function projectWorldSnapshot(
  world: ServerWorld,
  view: BoardView,
  reach: WorldReach,
  handItems: HandItems = BARE_HANDS,
) {
  const projected = projectWorldForClient(world, view);
  const slotTokens = slotTokensOf(projected.tools, handItems);
  const tokens = projected.tokens.map((token): ClientTokenView => ({
    ...token,
    options: interactionOptions(token.kind, slotTokens),
  }));
  return { ...projected, tokens, reach };
}
