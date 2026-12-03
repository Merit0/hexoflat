import { boardKeepsFog, type FogBoard } from './board-fog';
import { TransitionOverridesSchema } from '../content/transition-contract';
import { squadIdsOf, type BattleSquad, type Engagement } from '../squads/engagement';
import { sha256Hex } from '../utils/hash/sha256';
import type { SerializedWorld } from './server-world';
import type { TileDiff } from './tile-diff';
import { squadWatchRadius } from '../squads/squad-vision';
import { EHexCollision } from '../abstraction/hexobject-abstraction';
import { coordinateKey } from '../utils/hex-utils';

interface SquadBlock {
  members: string[];
  watcher: boolean;
}

function squadOf(tile: object): { creature: Record<string, unknown>; squad: SquadBlock } | null {
  const creature = (
    (tile as { hexobject?: unknown }).hexobject as { creature?: Record<string, unknown> } | null
  )?.creature;
  const squad = creature?.squad as SquadBlock | undefined;
  return creature && squad && Array.isArray(squad.members) ? { creature, squad } : null;
}

function withoutLootTable<T extends object>(tile: T): T {
  const construction = (
    (tile as { hexobject?: unknown }).hexobject as { construction?: Record<string, unknown> } | null
  )?.construction;
  if (!construction || !('lootTableId' in construction)) return tile;
  const copy = structuredClone(tile);
  const hidden = (copy as { hexobject: { construction: Record<string, unknown> } }).hexobject;
  delete hidden.construction.lootTableId;
  return copy;
}

function withoutContainer<T extends object>(tile: T): T {
  const object = (tile as { hexobject?: unknown }).hexobject as Record<string, unknown> | null;
  if (!object || !('container' in object)) return tile;
  const copy = structuredClone(tile);
  delete (copy as { hexobject: Record<string, unknown> }).hexobject.container;
  return copy;
}

function withoutHiddenObject<T extends object>(tile: T): T {
  if (!('hiddenObject' in tile)) return tile;
  const copy = { ...tile };
  const visible = copy as { hiddenObject?: unknown; hexobject?: { collision?: EHexCollision } };
  delete visible.hiddenObject;
  return visible.hexobject?.collision === EHexCollision.SOLID
    ? copy
    : { ...copy, movementBlocked: true };
}

export type ProjectedBoard = 'FOGGED' | 'UNFOGGED';

export type BoardView = 'PLAYER' | 'DEV_WHOLE_BOARD';

const FOGGED_CELL_FIELDS = new Set([
  'imagePath',
  'tileKey',
  'coordinates',
  'isRevealed',
  'terrain',
  'exit',
  'regionId',
]);

interface FogView {
  isRevealed?: boolean;
  hexobject?: { alwaysVisible?: boolean } | null;
}

function seenOnBoard(tile: object): boolean {
  const view = tile as FogView;
  return !!view.isRevealed || !!view.hexobject?.alwaysVisible;
}

function foggedCell<T extends object>(tile: T): T {
  const cell = Object.fromEntries(
    Object.entries(tile).filter(([field]) => FOGGED_CELL_FIELDS.has(field)),
  );
  return { ...cell, hexobject: null, resourceSpawner: null, pendingAction: null } as T;
}

export function projectedBoardOf(board: FogBoard, view: BoardView): ProjectedBoard {
  return boardKeepsFog(board) && view === 'PLAYER' ? 'FOGGED' : 'UNFOGGED';
}

export function projectTileForClient<T extends object>(tile: T, board: ProjectedBoard): T {
  if (board === 'FOGGED' && !seenOnBoard(tile)) return foggedCell(tile);
  const clean = withoutHiddenObject(withoutContainer(withoutLootTable(tile)));
  const found = squadOf(clean);
  if (!found) return clean;
  const copy = structuredClone(clean);
  const { creature, squad } = squadOf(copy)!;
  const range = typeof creature.visionRange === 'number' ? creature.visionRange : undefined;
  creature.visionRange = squadWatchRadius(squad, range);
  if (creature.scouted !== true && squad.members.length > 1) {
    const leader = squad.members[0];
    squad.members = squad.members.map(() => leader);
  }
  return copy;
}

interface EngagedWorld {
  engagement: Engagement | null;
  map: { tiles: readonly object[] };
}

function battleSquadOf(tile: object): BattleSquad {
  const placed = tile as { coordinates: BattleSquad['coordinates']; hexobject: object };
  const plain = {
    coordinates: { ...placed.coordinates },
    hexobject: JSON.parse(JSON.stringify(placed.hexobject)) as object,
  };
  const { hexobject } = projectTileForClient(plain, 'UNFOGGED');
  return { coordinates: plain.coordinates, hexobject };
}

export function projectEngagementForViewer(
  world: EngagedWorld,
  viewerHeroId: string | null,
): Engagement | null {
  if (!world.engagement) return null;
  const engagement = { ...world.engagement };
  delete engagement.squads;
  if (!viewerHeroId || !engagement.heroIds.includes(viewerHeroId)) return engagement;
  const byId = new Map(
    world.map.tiles.flatMap((tile) => {
      const id = squadOf(tile) ? (tile as { hexobject: { id?: unknown } }).hexobject.id : null;
      return typeof id === 'string' ? [[id, tile] as const] : [];
    }),
  );
  const squads = squadIdsOf(engagement).flatMap((id) => {
    const tile = byId.get(id);
    return tile ? [battleSquadOf(tile)] : [];
  });
  return { ...engagement, squads };
}

export function projectDiffsForClient(
  diffs: readonly TileDiff[],
  board: ProjectedBoard,
): TileDiff[] {
  return diffs.map((diff) => ({ ...diff, tile: projectTileForClient(diff.tile, board) }));
}

type ConfigPlacement = SerializedWorld['map']['config'][number];

function withoutTransition(placement: ConfigPlacement): ConfigPlacement {
  const overrides = placement.hexobject?.overrides;
  if (!overrides || !Object.keys(TransitionOverridesSchema.shape).some((key) => key in overrides))
    return placement;
  const kept = Object.fromEntries(
    Object.entries(overrides).filter(([key]) => !(key in TransitionOverridesSchema.shape)),
  );
  return { ...placement, hexobject: { ...placement.hexobject!, overrides: kept } };
}

function projectConfigForClient(map: SerializedWorld['map'], board: ProjectedBoard) {
  return visibleConfig(map, board).map(withoutTransition);
}

function visibleConfig(map: SerializedWorld['map'], board: ProjectedBoard) {
  if (board !== 'FOGGED') return map.config;
  const seen = new Set(
    map.tiles.filter(seenOnBoard).map((tile) => coordinateKey(tile.coordinates!)),
  );
  return map.config.flatMap((placement) => {
    const coordinates = placement.coordinates.filter((at) => seen.has(coordinateKey(at)));
    return coordinates.length ? [{ ...placement, coordinates }] : [];
  });
}

export function cosmeticSeedFor(serverSeed: string): string {
  return sha256Hex(`cosmetic:${serverSeed}`);
}

function projectDescriptorForClient(descriptor: unknown): unknown {
  if (!descriptor || typeof descriptor !== 'object' || !('seed' in descriptor)) return descriptor;
  const { seed } = descriptor;
  const projected =
    typeof seed === 'string' ? { ...descriptor, seed: cosmeticSeedFor(seed) } : descriptor;
  const params = 'params' in projected ? projected.params : null;
  if (!params || typeof params !== 'object' || !('delveRoster' in params)) return projected;
  return {
    ...projected,
    params: Object.fromEntries(Object.entries(params).filter(([key]) => key !== 'delveRoster')),
  };
}

export function projectWorldForClient(
  world: SerializedWorld,
  view: BoardView,
  viewerHeroId: string | null = null,
): SerializedWorld {
  const board = projectedBoardOf(world, view);
  const projected = {
    ...world,
    engagement: projectEngagementForViewer(world, viewerHeroId),
    worldSeed: cosmeticSeedFor(world.worldSeed),
    descriptor: projectDescriptorForClient(world.descriptor),
    map: {
      ...world.map,
      config: projectConfigForClient(world.map, board),
      tiles: world.map.tiles.map((tile) => projectTileForClient(tile, board)),
    },
    battle: null,
  };
  delete projected.boardGeneration;
  delete projected.entryPuzzle;
  delete projected.nextTokenSerial;
  delete projected.owner;
  return projected;
}
