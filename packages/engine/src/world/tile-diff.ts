import type { THexobject } from '../abstraction/hexobject-abstraction';
import HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { TokenIdTakenError } from '../map/models/token-registry';
import { DEFAULT_TERRAIN } from '../boards/terrain';
import { coordinateKey } from '../utils/hex-utils';
import type { GameBoards } from './game-boards';

export type TileSnapshot = Map<string, string>;

type SerializedTile = ReturnType<HexMapModel['toJSON']>['tiles'][number];

export function snapshotTiles(map: HexMapModel): TileSnapshot {
  const snapshot: TileSnapshot = new Map();
  for (const tile of map.toJSON().tiles) {
    snapshot.set(coordinateKey(tile.coordinates), JSON.stringify(tile));
  }
  return snapshot;
}

export interface TileDiff {
  coordinates: { columnIndex: number; rowIndex: number };
  tile: SerializedTile;
}

export function diffTiles(before: TileSnapshot, map: HexMapModel): TileDiff[] {
  const diffs: TileDiff[] = [];
  for (const tile of map.toJSON().tiles) {
    const raw = JSON.stringify(tile);
    if (before.get(coordinateKey(tile.coordinates)) !== raw) {
      diffs.push({ coordinates: { ...tile.coordinates }, tile });
    }
  }
  return diffs;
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

function savedTokensOf(tile: SerializedTile): THexobject[] {
  return [tile.hexobject, tile.hiddenObject].filter((token): token is THexobject => !!token);
}

function adoptState(live: THexobject, built: THexobject): THexobject {
  const target = live as unknown as Record<string, unknown>;
  for (const key of Object.keys(target)) if (!(key in built)) delete target[key];
  Object.assign(target, built);
  return live;
}

function refuseForeignIds(
  map: HexMapModel,
  targets: readonly DiffTarget[],
  game: GameBoards,
): void {
  const cleared = new Set(
    targets.flatMap(({ target }) => [target.tokenId, target.coveredTokenId]).filter(Boolean),
  );
  for (const { diff } of targets)
    for (const { id } of savedTokensOf(diff.tile))
      if (!cleared.has(id) && !map.tokens.holds(id) && game.tokenById(id) !== null)
        throw new TokenIdTakenError(id);
}

function clearTargets(targets: readonly DiffTarget[]): Map<string, THexobject> {
  const held = new Map<string, THexobject>();
  for (const { target } of targets) {
    for (const token of [target.hexobject, target.hiddenObject])
      if (token) held.set(token.id, token);
    target.hexobject = null;
    target.hiddenObject = null;
  }
  return held;
}

export function applyTileDiffs(
  map: HexMapModel,
  diffs: readonly TileDiff[],
  game: GameBoards,
): { columnIndex: number; rowIndex: number }[] {
  const targets = targetsOf(map, diffs);
  refuseForeignIds(map, targets, game);
  const held = clearTargets(targets);
  const placed = (saved: THexobject | null | undefined): THexobject | null => {
    if (!saved) return null;
    const built = HexMapModel.hydrateHexobject(saved);
    const live = held.get(built.id) ?? map.tokens.byId(built.id);
    return live ? adoptState(live, built) : built;
  };
  for (const { diff, target } of targets) {
    const { tile } = diff;
    target.isRevealed = tile.isRevealed ?? false;
    target.hexBackgroundImagePath = tile.imagePath ?? '';
    target.hexobject = placed(tile.hexobject);
    target.hiddenObject = placed(tile.hiddenObject);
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
