import { boardKeepsFog, type FogBoard } from './board-fog';
import { DEFAULT_TERRAIN } from '../boards/terrain';
import type { ClientEngagement, Engagement } from '../squads/engagement';
import { sha256Hex } from '../utils/hash/sha256';
import type { BoardDescriptor } from '../boards/board-descriptors';
import type { ClientCellView, serializeWorld, ServerWorld } from './server-world';
import { coordinateKey } from '../utils/hex-utils';
import type { ISerializedHexTile } from '../map/models/hex-map-model';

export type ProjectedBoard = 'FOGGED' | 'UNFOGGED';

export type BoardView = 'PLAYER' | 'DEV_WHOLE_BOARD';

export class InvalidClientCellError extends Error {
  readonly code = 'INVALID_CLIENT_CELL';

  constructor(boardId: string, field: 'coordinates' | 'background') {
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

export function cosmeticSeedFor(serverSeed: string): string {
  return sha256Hex(`cosmetic:${serverSeed}`);
}

function projectDescriptorForClient(descriptor: BoardDescriptor | null) {
  if (descriptor?.kind !== 'RECIPE') return structuredClone(descriptor);
  const { kind, recipeId, version, seed, attempt, params } = descriptor;
  return {
    kind,
    recipeId,
    version,
    seed: cosmeticSeedFor(seed),
    params: params.tier === undefined ? {} : { tier: params.tier },
    attempt,
  };
}

function projectRevealedCell(
  boardId: string,
  tile: Pick<ISerializedHexTile, 'coordinates' | 'terrain' | 'exit' | 'regionId'>,
  background: string | undefined,
): Extract<ClientCellView, { kind: 'revealed' }> {
  if (!tile.coordinates) throw new InvalidClientCellError(boardId, 'coordinates');
  if (!background) throw new InvalidClientCellError(boardId, 'background');
  return {
    kind: 'revealed',
    coordinates: { ...tile.coordinates },
    cellType: tile.terrain ?? DEFAULT_TERRAIN,
    mapConnector: tile.exit ?? null,
    regionId: tile.regionId ?? null,
    background,
  };
}

export function revealedCellsOf(
  world: ServerWorld,
  previouslyHidden: ReadonlySet<string>,
  view: BoardView,
) {
  if (!previouslyHidden.size || projectedBoardOf(world, view) !== 'FOGGED') return [];
  return world.map.tiles
    .filter(
      ({ isRevealed, coordinates }) =>
        isRevealed && previouslyHidden.has(coordinateKey(coordinates)),
    )
    .map((tile) => projectRevealedCell(world.mapId, tile, tile.hexBackgroundImagePath));
}

export function projectWorldForClient(world: ReturnType<typeof serializeWorld>, view: BoardView) {
  const board = projectedBoardOf(world, view);
  const cells = world.map.tiles.map((tile): ClientCellView => {
    if (board !== 'FOGGED' || tile.isRevealed)
      return projectRevealedCell(world.mapId, tile, tile.imagePath);
    if (!tile.coordinates) throw new InvalidClientCellError(world.mapId, 'coordinates');
    return { kind: 'hidden', coordinates: { ...tile.coordinates } };
  });
  return {
    boardId: world.mapId,
    cells,
    contentVersion: world.contentVersion,
    locationKey: world.locationKey,
    descriptor: projectDescriptorForClient(world.descriptor),
    dropContext: { ...world.dropContext },
    heroCoordinates: world.heroCoordinates && { ...world.heroCoordinates },
    worldSeed: cosmeticSeedFor(world.worldSeed),
    engagement: projectEngagementForClient(world.engagement),
    ...(world.questEntrances ? { questEntrances: { ...world.questEntrances } } : {}),
  };
}
