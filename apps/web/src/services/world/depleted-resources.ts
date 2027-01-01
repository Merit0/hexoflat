import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { isTerrainPassable, TERRAIN } from '@hexoflat/engine/boards/terrain';
import { getPrototype } from '@hexoflat/engine';
import { contentKey } from '@hexoflat/engine/content/content-keys';
import type { THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { MapRegistry } from '@hexoflat/engine/registry/world-map-registry';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { DRAWN_TOKEN_KINDS } from '@hexoflat/engine/world/enabled-token-kinds';
import type { BoardSnapshot } from '@/services/world/board-snapshot';

export type DepletedResources = ReadonlyMap<string, THexobjectKey>;

type Board = Pick<BoardSnapshot, 'locationKey' | 'cells' | 'tokens' | 'descriptor'>;
type RevealedCell = Extract<BoardSnapshot['cells'][number], { kind: 'revealed' }>;

function wallKeyOf(
  { locationKey, descriptor }: Pick<Board, 'locationKey' | 'descriptor'>,
  { cellType }: RevealedCell,
): string | undefined {
  const { symbol } = TERRAIN[cellType];
  if (symbol === null || isTerrainPassable(cellType)) return undefined;
  if (descriptor?.kind === 'RECIPE') return descriptor.params.boundaryKind;
  return MapRegistry.get(locationKey).staticDrawing?.legend[symbol]?.hexobjectKey;
}

function resourceOfWall(
  board: Pick<Board, 'locationKey' | 'descriptor'>,
  cell: RevealedCell,
): THexobjectKey | null {
  const key = wallKeyOf(board, cell);
  if (!key) return null;
  const kind = contentKey(key);
  const isLaid = DRAWN_TOKEN_KINDS.has(kind);
  return isLaid && getPrototype(kind).groupType === EHexobjectGroup.RESOURCE ? kind : null;
}

export function depletedResourcesOf(board: Board): DepletedResources {
  const { cells, tokens } = board;
  const occupied = new Set(tokens.map(({ coordinates }) => coordinateKey(coordinates)));
  const depleted = new Map<string, THexobjectKey>();
  for (const cell of cells) {
    const key = coordinateKey(cell.coordinates);
    if (cell.kind !== 'revealed' || occupied.has(key)) continue;
    const kind = resourceOfWall(board, cell);
    if (kind) depleted.set(key, kind);
  }
  return depleted;
}
