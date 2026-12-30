import type { THexobject } from '../abstraction/hexobject-abstraction';
import { delveBoundarySchema } from '../content/delves/delve-profile-schema';
import type { ProgressState } from '../aggregates/progress-state';
import { portalOptions, toolUsesOf } from '../hero-portal/options';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { boardKeepsFog, type FogBoard } from './board-fog';
import type { ClientEngagement, Engagement } from '../squads/engagement';
import type { BoardDescriptor } from '../boards/board-descriptors';
import type { ClientCellView, ClientTokenView, ServerWorld, WorldReach } from './server-world';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { CONTENT_VERSION } from '../content/content-version';
import { toolsOf, type ActorTool } from '../tools/hero-tools';
import {
  interactionOptions,
  slotTokensOf,
  type HandItems,
} from '../token-interaction/interaction-options';
import { coordinateKey } from '../utils/hex-utils';
import { activeBehaviorOf } from './active-behavior';
import { explorerOf } from './game-boards';
import { isHeroToken } from './hero-presence';
import { isCovered, tokensOnBoard } from './token-commands';
import { TokenRegistry } from './token-registry';
import { shownKindOf, worldDropContext } from './server-world';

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
  const { tier } = params;
  const boundary = delveBoundarySchema.safeParse(params.boundary).data;
  return {
    kind,
    recipeId,
    version,
    params: {
      ...(tier === undefined ? {} : { tier }),
      ...(boundary ? { boundaryKind: boundary.hexobjectKey } : {}),
    },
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

function faceViewOf(token: THexobject): Pick<ClientTokenView, 'face' | 'activeKind'> {
  if (!token.twoSided) return {};
  const { activeFace: face } = token.twoSided;
  return face === 'BACK'
    ? { face, activeKind: activeBehaviorOf(token)?.hexobjectKey ?? null }
    : { face };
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
        .map((token) => ({
          id: token.id,
          kind: token.hexobjectKey,
          coordinates: { ...coordinates },
          ...faceViewOf(token),
        })),
    );
}

function withOptions(
  { map, locationKey }: Pick<ServerWorld, 'map' | 'locationKey'>,
  tokens: readonly Omit<ClientTokenView, 'options'>[],
  tools: readonly ActorTool[],
  handItems: HandItems,
  heroPortal?: ProgressState['heroPortal'],
): ClientTokenView[] {
  const slotTokens = slotTokensOf(tools, handItems);
  return tokens.map((token) => {
    if (token.activeKind === null || isCovered(map, token.id)) return { ...token, options: [] };
    const kind = shownKindOf(token);
    const options = interactionOptions(kind, slotTokens, locationKey);
    return {
      ...token,
      options: portalOptions({ id: token.id, kind }, map.id, heroPortal, options),
    };
  });
}

function actorToolsOn(map: HexMapModel): readonly ActorTool[] {
  const actor = tokensOnBoard(map).find(isHeroToken);
  return actor ? toolsOf(actor.id) : [];
}

export function revealedTokensOf(
  world: ServerWorld,
  cells: readonly IHexCoordinates[],
  view: BoardView,
  handItems: HandItems,
  progress?: ProgressState,
): ClientTokenView[] {
  const board = projectedBoardOf(world, view);
  if (board !== 'FOGGED') return [];
  const { map } = world;
  const revealed = new Set(cells.map(coordinateKey));
  const tokens = visibleTokensOf(map, board).filter(({ coordinates }) =>
    revealed.has(coordinateKey(coordinates)),
  );
  return withOptions(world, tokens, actorToolsOn(map), handItems, progress?.heroPortal);
}

export function projectWorldForClient(world: ServerWorld, view: BoardView) {
  const { map, background, questEntrances } = world;
  const board = projectedBoardOf(world, view);
  const cells = map.cells.map((tile): ClientCellView => {
    if (isCellShown(map, tile.coordinates, board))
      return projectRevealedCell(map.id, tile, background);
    return { kind: 'hidden', coordinates: { ...tile.coordinates } };
  });
  return {
    boardId: map.id,
    cells,
    tokens: visibleTokensOf(map, board),
    tools: actorToolsOn(map),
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
  progress?: ProgressState,
) {
  const projected = projectWorldForClient(world, view);
  const tokens = withOptions(
    world,
    projected.tokens,
    projected.tools,
    handItems,
    progress?.heroPortal,
  );
  const toolUses = progress ? toolUsesOf(world, progress, handItems) : [];
  return { ...projected, tokens, reach, ...(toolUses.length ? { toolUses } : {}) };
}
