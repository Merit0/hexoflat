import { boardKeepsFog, type FogBoard } from './board-fog';
import { DEFAULT_TERRAIN } from '../boards/terrain';
import type { ClientEngagement, Engagement } from '../squads/engagement';
import { sha256Hex } from '../utils/hash/sha256';
import type { BoardDescriptor } from '../boards/board-descriptors';
import type { ClientCellView, serializeWorld } from './server-world';
import type { TileDiff } from './tile-diff';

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

export function projectDiffsForClient(
  diffs: readonly TileDiff[],
  board: ProjectedBoard,
): TileDiff[] {
  return diffs.map((diff) => {
    if (board !== 'FOGGED' || diff.tile.isRevealed) return { ...diff };
    const { imagePath, tileKey, coordinates, isRevealed, terrain, exit, regionId } = diff.tile;
    const tile = {
      imagePath,
      tileKey,
      coordinates,
      isRevealed,
      ...(terrain === undefined ? {} : { terrain }),
      ...(exit === undefined ? {} : { exit }),
      ...(regionId === undefined ? {} : { regionId }),
      hexobject: null,
      resourceSpawner: null,
      pendingAction: null,
    };
    return { ...diff, tile };
  });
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

export function projectWorldForClient(world: ReturnType<typeof serializeWorld>, view: BoardView) {
  const board = projectedBoardOf(world, view);
  const cells = world.map.tiles.map((tile): ClientCellView => {
    if (!tile.coordinates) throw new InvalidClientCellError(world.mapId, 'coordinates');
    const coordinates = { ...tile.coordinates };
    if (board === 'FOGGED' && !tile.isRevealed) return { kind: 'hidden', coordinates };
    if (!tile.imagePath) throw new InvalidClientCellError(world.mapId, 'background');
    return {
      kind: 'revealed',
      coordinates,
      cellType: tile.terrain ?? DEFAULT_TERRAIN,
      mapConnector: tile.exit ?? null,
      regionId: tile.regionId ?? null,
      background: tile.imagePath,
    };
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
