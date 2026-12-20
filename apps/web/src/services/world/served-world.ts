import { routeToLocation } from '@/services/world/location-navigator';
import { InvalidWorldResponseError } from '@/services/inventory/world-command-result';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { DELVE_LOCATION } from '@hexoflat/engine/registry/location-key';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import type { WorldWalk } from '@hexoflat/engine/world/server-world';
import {
  InvalidBoardSnapshotError,
  parseBoardSnapshot,
  type BoardSnapshot,
} from './board-snapshot';
import { walkRevealedCells } from './apply-walk';
import { queueDescentReveal } from './board-reveals';
import { fetchWorldDocument } from '@/services/player/world-cache';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import type { THeroToolKey } from '@hexoflat/engine/content/equipment.content';
import { HEXOBJECT_KEYS, type THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { heldItemForHint } from '@/composables/use-stop-tool-when-unequipped';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import type { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import type { WorldClientHint } from '@hexoflat/engine/world/server-ports';
import {
  ensurePresence,
  refusedWorldCommand,
  sendWorldCommand,
  type WorldCommandResult,
} from '@/services/inventory/inventory-sync';
import type { AppliedWorldCommandResult } from '@/services/inventory/world-command-result';
import { MAP_MISMATCH } from '@hexoflat/engine/world/map-guard';
import { HERO_ELSEWHERE } from '@hexoflat/engine/world/enter-rule';
import { apiClient } from '@/api/client';
import { heldLocationKey, reportStaleAnswer } from '@/services/world/presence-location';
import {
  cachedServerWorld,
  evictStaleServerWorld,
  forgetServerWorld,
  rememberServerWorld,
} from '@/services/player/world-sync';

export { rememberServerWorld as cacheServedDocument };

export function readCachedWorld(locationKey: LocationKey): BoardSnapshot | null {
  return cachedServerWorld(locationKey);
}

export async function refetchServedWorld(): Promise<BoardSnapshot | null> {
  const body = await apiClient
    .get<Record<string, unknown> | null>('/player/world')
    .catch(() => null);
  if (!body) return null;
  const snapshot = { ...body };
  delete snapshot.battleView;
  delete snapshot.serverNowMs;
  try {
    return parseBoardSnapshot(snapshot);
  } catch (error) {
    if (!(error instanceof InvalidBoardSnapshotError)) throw error;
    const locationKey = heldLocationKey();
    return locationKey ? fetchWorldDocument(locationKey).catch(() => null) : null;
  }
}

export type ServerStepOutcome =
  | {
      kind: 'applied';
      ok: true;
      code?: never;
      moved: boolean;
      ambush: ClientEngagement | null;
      walk?: WorldWalk;
    }
  | { kind: 'refused'; ok: false; code: string | undefined; moved: false; at: IHexCoordinates }
  | { kind: 'rejected'; ok: false; code: string | undefined; moved: false };

type WalkDestination = LocationKey | null | undefined;
type WalkPlayback = (
  board: BoardSnapshot,
  steps: WorldWalk['steps'],
  apply: () => WalkDestination,
) => Promise<WalkDestination>;
let playWalk: WalkPlayback | undefined;

export function registerWalkPlayback(play: WalkPlayback): () => void {
  playWalk = play;
  return () => {
    if (playWalk === play) playWalk = undefined;
  };
}

export type WalkCommand =
  | { type: 'WORLD_MOVE_TO' | 'REQUEST_EFFORT_STEP'; payload: { target: IHexCoordinates } }
  | { type: 'ANSWER_EFFORT_STEP'; payload: { challengeId: string; answer: number } };

export function refusedStep(code: string | undefined): ServerStepOutcome {
  return { kind: 'rejected', ok: false, code, moved: false };
}

export async function walkOnServerWorld(
  at: { locationKey: LocationKey; mapId: string; heldBoard(): BoardSnapshot | null },
  { type, payload }: WalkCommand,
  apply: (result: AppliedWorldCommandResult) => WalkDestination,
): Promise<ServerStepOutcome> {
  if (!(await ensurePresence(at))) return refusedStep(HERO_ELSEWHERE);
  const result = await sendWorldCommand(type, { expectedMapId: at.mapId, ...payload });
  if (result.ok && (type === 'WORLD_MOVE_TO' || result.travel) && !result.walk) {
    throw new InvalidWorldResponseError('Missing walk receipt');
  }
  if (!result.ok && !result.at && result.code !== MAP_MISMATCH) return refusedStep(result.code);
  const board = at.heldBoard();
  if (!board || result.code === MAP_MISMATCH) {
    evictStaleServerWorld(at.locationKey, at.mapId);
    keepStaleAnswer(result);
    return refusedStep(MAP_MISMATCH);
  }
  if (!result.ok) {
    return result.at
      ? { kind: 'refused', ok: false, code: result.code, moved: false, at: result.at }
      : refusedStep(result.code);
  }
  if (!result.replayed && !result.travel) queueStepDescentReveal(board, result);
  const walk = result.walk;
  const playback = !result.replayed && walk?.steps.length ? playWalk : undefined;
  const commit = () => apply(result);
  const destination = playback && walk ? await playback(board, walk.steps, commit) : commit();
  if (playback && (destination ? heldLocationKey() !== destination : !at.heldBoard())) {
    return refusedStep(MAP_MISMATCH);
  }
  if (destination) await routeToLocation(destination);
  if (result.replayed) return { kind: 'applied', ok: true, moved: false, ambush: null };
  const ambushed = result.events.some((event) => event.type === 'AMBUSH');
  const moved = !!walk?.steps.length;
  return {
    kind: 'applied',
    ok: true,
    moved,
    walk,
    ambush: ambushed ? (result.engagement ?? null) : null,
  };
}

function queueStepDescentReveal(board: BoardSnapshot, result: WorldCommandResult): void {
  if (!result.events.some(({ type }) => type === 'EFFECT_APPLIED')) return;
  const cells = [
    ...walkRevealedCells(result),
    ...board.cells.filter(({ kind }) => kind === 'revealed'),
  ];
  const tiles = cells.map(({ coordinates }) => ({
    coordinates,
    isRevealed: true,
    hexobject: { hexobjectKey: HEXOBJECT_KEYS.DELVE_DESCENT },
  }));
  queueDescentReveal(`${board.locationKey}:${board.boardId}`, tiles, result.events);
}

export interface ReplayDeps {
  tool: {
    activeTool: THeroToolKey | null;
    lockTool(tile: HexTileModel, endsAt: number): void;
    unlockTool(): void;
    stopTool(): void;
    clearResolvedActions(): void;
    addTreeCut(amount: number): void;
    collectStones(amount: number): void;
  };
  gathering: { add(key: THexobjectKey, amount: number): void };
  events: { push(source: string, text: string, type?: 'ACTION'): void };
  hero: { hero: { name: string } };
  tileAt(coordinates: IHexCoordinates): HexTileModel | null;
}

export function replayEffects(effects: WorldCommandResult['effects'], deps: ReplayDeps): void {
  for (const effect of effects) {
    switch (effect.kind) {
      case 'lockTool': {
        const tile = deps.tileAt(effect.coordinates);
        if (tile) deps.tool.lockTool(tile, effect.endsAt);
        break;
      }
      case 'unlockTool':
        deps.tool.unlockTool();
        break;
      case 'stopTool':
        deps.tool.stopTool();
        break;
      case 'clearResolvedActions':
        deps.tool.clearResolvedActions();
        break;
      case 'setActiveTool':
        deps.tool.activeTool = effect.key;
        break;
      case 'treeCut':
        deps.tool.addTreeCut(effect.amount);
        break;
      case 'stones':
        deps.tool.collectStones(effect.amount);
        break;
      case 'gather':
        deps.gathering.add(effect.key, effect.amount);
        break;
      case 'log':
        deps.events.push(effect.source || deps.hero.hero.name || 'Hero', effect.text, 'ACTION');
        break;
      case 'heal':
        break;
    }
  }
}

export function changedWorldCoordinates(
  boardId: string,
  result: WorldCommandResult,
): IHexCoordinates[] {
  const revealed = walkRevealedCells(result);
  const redraw = new Map(
    revealed.map(({ coordinates }) => [coordinateKey(coordinates), coordinates]),
  );
  for (const event of result.tokenEvents ?? []) {
    if (event.payload.boardId !== boardId) continue;
    const spots =
      event.type === 'TOKEN_MOVED' ? [event.payload.from, event.payload.to] : [event.payload];
    for (const { at, layer } of spots) {
      if (layer === 'TOP') redraw.set(coordinateKey(at), at);
    }
  }
  return [...redraw.values()];
}

export function buildClientHint(tool: {
  isDragging: boolean;
  hover: IHexCoordinates | null;
  activeTool: THeroToolKey | null;
  activeItemId?: string | null;
}): WorldClientHint {
  const { weapon, shield } = useHeroInventoryStore().equippedItems;
  const held =
    tool.activeTool && tool.activeTool !== HEXOBJECT_KEYS.HAND
      ? heldItemForHint([weapon, shield], tool.activeTool, tool.activeItemId)
      : undefined;
  return {
    tool: {
      dragging: tool.isDragging,
      hover: tool.hover
        ? { columnIndex: tool.hover.columnIndex, rowIndex: tool.hover.rowIndex }
        : null,
      active: held || !tool.activeTool ? tool.activeTool : HEXOBJECT_KEYS.HAND,
      ...(held ? { itemId: held.id } : {}),
    },
  };
}

export function hasDueWork(map: HexMapModel, now: number): boolean {
  return map.tiles.some(
    (tile) =>
      (tile.pendingAction !== null && tile.pendingAction.endsAt <= now) ||
      (tokenIdOn(map, tile) === null &&
        !!tile.resourceSpawner?.enabled &&
        typeof tile.resourceSpawner.nextSpawnAt === 'number' &&
        tile.resourceSpawner.nextSpawnAt <= now),
  );
}

export function tickServerWorld(
  at: { locationKey: LocationKey; mapId: string; from: IHexCoordinates },
  client: WorldClientHint,
): Promise<WorldCommandResult> {
  return sendWorldCommand('WORLD_TICK', { expectedMapId: at.mapId, client });
}

export async function actOnServerWorld(
  at: { locationKey: LocationKey; mapId: string; from: IHexCoordinates },
  action: { coordinates: IHexCoordinates; actionType: string; toolKey: string },
  client: WorldClientHint,
): Promise<WorldCommandResult> {
  if (!(await ensurePresence(at))) return refusedWorldCommand(HERO_ELSEWHERE, at.mapId);
  return sendWorldCommand('WORLD_ACTION', {
    expectedMapId: at.mapId,
    coordinates: {
      columnIndex: action.coordinates.columnIndex,
      rowIndex: action.coordinates.rowIndex,
    },
    actionType: action.actionType,
    toolKey: action.toolKey,
    client,
  });
}

export async function travelOnServer(
  at: { locationKey: LocationKey; mapId: string; from: IHexCoordinates },
  via: { kind: 'gate'; coordinates: IHexCoordinates },
): Promise<WorldCommandResult> {
  if (!(await ensurePresence(at))) return refusedWorldCommand(HERO_ELSEWHERE, at.mapId);
  const { columnIndex, rowIndex } = via.coordinates;
  return sendWorldCommand('WORLD_TRAVEL', {
    expectedMapId: at.mapId,
    via: { kind: via.kind, coordinates: { columnIndex, rowIndex } },
  });
}

export function installTravelledWorlds(
  result: WorldCommandResult,
  arrive?: (destination: BoardSnapshot) => void,
): LocationKey | null {
  if (!result.ok) return null;
  const { travel } = result;
  const destination = travel && parseBoardSnapshot(travel.world);
  if (destination && destination.locationKey !== travel.locationKey) {
    throw new InvalidBoardSnapshotError('Travel location does not match the destination snapshot');
  }
  const touched = (result.touched ?? []).map(({ world }) => parseBoardSnapshot(world));
  if (destination) {
    forgetServerWorld(DELVE_LOCATION);
    rememberServerWorld(destination);
  }
  for (const snapshot of touched) rememberServerWorld(snapshot);
  if (destination) arrive?.(destination);
  return destination?.locationKey ?? null;
}

export function keepStaleAnswer(result: WorldCommandResult): void {
  if (!result.ok) return;
  installTravelledWorlds(result);
  reportStaleAnswer(result.mapId);
}

type PortalAt = { locationKey: LocationKey; mapId: string; from: IHexCoordinates };

export async function portalCommandOnServer(
  at: PortalAt,
  type: 'WORLD_PORTAL_OPEN' | 'WORLD_PORTAL_ENTER' | 'WORLD_PORTAL_CLOSE' | 'WORLD_PORTAL_FLEE',
  payload: Record<string, unknown> = {},
): Promise<WorldCommandResult> {
  if (!(await ensurePresence(at))) return refusedWorldCommand(HERO_ELSEWHERE, at.mapId);
  return sendWorldCommand(type, { expectedMapId: at.mapId, ...payload });
}
