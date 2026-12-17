import HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { DEFAULT_TERRAIN } from '../boards/terrain';
import { coordinateKey } from '../utils/hex-utils';

type SerializedTile = ReturnType<HexMapModel['toJSON']>['tiles'][number];

export interface TileDiff {
  coordinates: { columnIndex: number; rowIndex: number };
  tile: SerializedTile;
}

interface DiffTarget {
  diff: TileDiff;
  target: HexTileModel;
}

function targetsOf(map: HexMapModel, diffs: readonly TileDiff[]): DiffTarget[] {
  const cells = new Map(map.tiles.map((tile) => [coordinateKey(tile.coordinates), tile]));
  return diffs.flatMap((diff) => {
    const target = cells.get(coordinateKey(diff.coordinates));
    return target ? [{ diff, target }] : [];
  });
}

export function applyTileDiffs(
  map: HexMapModel,
  diffs: readonly TileDiff[],
): { columnIndex: number; rowIndex: number }[] {
  const targets = targetsOf(map, diffs);
  for (const { diff, target } of targets) {
    const { tile } = diff;
    target.isRevealed = tile.isRevealed ?? false;
    target.hexBackgroundImagePath = tile.imagePath ?? '';
    target.movementBlocked = tile.movementBlocked ?? false;
    target.resourceSpawner = tile.resourceSpawner ?? null;
    target.pendingAction = tile.pendingAction ?? null;
    target.terrain = tile.terrain ?? DEFAULT_TERRAIN;
    target.exit = tile.exit;
    target.regionId = tile.regionId;
    target.secretPathNumber = tile.secretPathNumber;
  }
  return targets.map(({ diff }) => ({ ...diff.coordinates }));
}
