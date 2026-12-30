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

type Board = Pick<BoardSnapshot, 'locationKey' | 'cells' | 'tokens'>;
type RevealedCell = Extract<BoardSnapshot['cells'][number], { kind: 'revealed' }>;

function resourceOfWall(
  locationKey: Board['locationKey'],
  { cellType }: RevealedCell,
): THexobjectKey | null {
  const { symbol } = TERRAIN[cellType];
  if (symbol === null || isTerrainPassable(cellType)) return null;
  const entry = MapRegistry.get(locationKey).staticDrawing?.legend[symbol];
  if (!entry) return null;
  const kind = contentKey(entry.hexobjectKey);
  const isLaid = DRAWN_TOKEN_KINDS.has(kind);
  return isLaid && getPrototype(kind).groupType === EHexobjectGroup.RESOURCE ? kind : null;
}

export function depletedResourcesOf({ locationKey, cells, tokens }: Board): DepletedResources {
  const occupied = new Set(tokens.map(({ coordinates }) => coordinateKey(coordinates)));
  const depleted = new Map<string, THexobjectKey>();
  for (const cell of cells) {
    const key = coordinateKey(cell.coordinates);
    if (cell.kind !== 'revealed' || occupied.has(key)) continue;
    const kind = resourceOfWall(locationKey, cell);
    if (kind) depleted.set(key, kind);
  }
  return depleted;
}
