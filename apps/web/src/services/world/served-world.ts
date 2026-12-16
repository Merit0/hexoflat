import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { toRaw } from 'vue';
import { CONTENT_VERSION } from '@hexoflat/engine';
import { locationDropContext } from '@hexoflat/engine/registry/location-drop-context';
import { DELVE_LOCATION } from '@hexoflat/engine/registry/location-key';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { BoardDescriptor } from '@hexoflat/engine/boards/board-descriptors';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import {
  clientWorldSnapshotSchema,
  type ClientWorldSnapshot,
} from '@hexoflat/engine/world/server-world';
import { applyTileDiffs } from '@hexoflat/engine/world/tile-diff';
import { GameBoards } from '@hexoflat/engine/world/game-boards';
import { queueDescentReveal } from './board-reveals';
import { announceDelvePuzzleLost } from '@/services/delves/delve-messages';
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
import { MAP_MISMATCH } from '@hexoflat/engine/world/map-guard';
import { HERO_ELSEWHERE } from '@hexoflat/engine/world/enter-rule';
import { apiClient } from '@/api/client';
import { reportStaleAnswer } from '@/services/world/presence-location';
import {
  cachedWorldJson,
  evictStaleServerWorld,
  forgetServerWorld,
  cacheServerWorld,
} from '@/services/player/world-sync';

export function readCachedWorld(locationKey: LocationKey): ClientWorldSnapshot | null {
  const json = cachedWorldJson(locationKey);
  if (!json) return null;
  try {
    return clientWorldSnapshotSchema.parse(JSON.parse(json));
  } catch {
    forgetServerWorld(locationKey);
    return null;
  }
}

export async function refetchServedWorld(): Promise<ClientWorldSnapshot | null> {
  try {
    const body = await apiClient.get<Record<string, unknown> | null>('/player/world');
    return body ? clientWorldSnapshotSchema.parse(body) : null;
  } catch {
    return null;
  }
}

export function cacheServedDocument(document: ClientWorldSnapshot): void {
  cacheServerWorld(document.locationKey, JSON.stringify(document));
}

export function servedGameOf(map: HexMapModel): GameBoards {
  return GameBoards.ofBoard(toRaw(map));
}

export interface ServedWorldView {
  locationKey: LocationKey;
  mapId: string;
  map: HexMapModel;
  descriptor: BoardDescriptor | null;
  heroCoordinates: IHexCoordinates | null;
  worldSeed: string | null;
  engagement: ClientEngagement | null;
}

export function serverWorldJson(view: ServedWorldView): string {
  const cached = readCachedWorld(view.locationKey);
  const previous = cached?.mapId === view.mapId ? cached : null;
  const document: ClientWorldSnapshot = {
    contentVersion: CONTENT_VERSION,
    locationKey: view.locationKey,
    mapId: view.mapId,
    map: view.map.toJSON(),
    descriptor: view.descriptor,
    heroCoordinates: view.heroCoordinates,
    worldSeed: view.worldSeed ?? 'local',
    engagement: view.engagement,
    dropContext: previous?.dropContext ?? locationDropContext(view.locationKey, view.descriptor),
    battle: null,
    questEntrances: previous?.questEntrances,
  };
  return JSON.stringify(document);
}

export interface ServerStepOutcome {
  ok: boolean;
  code?: string;
  moved: boolean;
  ambush: ClientEngagement | null;
  changed: IHexCoordinates[];
}

export type WalkCommand =
  | { type: 'WORLD_STEP' | 'REQUEST_EFFORT_STEP'; payload: { target: IHexCoordinates } }
  | { type: 'ANSWER_EFFORT_STEP'; payload: { challengeId: string; answer: number } };

export function refusedStep(code: string | undefined): ServerStepOutcome {
  return { ok: false, code, moved: false, ambush: null, changed: [] };
}

export async function walkOnServerWorld(
  at: { locationKey: LocationKey; mapId: string; heldMap: () => HexMapModel | null },
  { type, payload }: WalkCommand,
): Promise<ServerStepOutcome> {
  if (!(await ensurePresence(at))) return refusedStep(HERO_ELSEWHERE);
  const result = await sendWorldCommand(type, { expectedMapId: at.mapId, ...payload });
  if (!result.ok) return refusedStep(result.code);
  const map = at.heldMap();
  if (!map) {
    evictStaleServerWorld(at.locationKey, at.mapId);
    keepStaleAnswer(result);
    return refusedStep(MAP_MISMATCH);
  }
  queueDescentReveal(
    `${at.locationKey}:${at.mapId}`,
    result.tileDiffs.map(({ tile }) => tile),
    result.events,
  );
  const changed = syncWorldTiles(map, at.mapId, result);
  announceDelvePuzzleLost(result.events);
  const ambushed = result.events.some((event) => event.type === 'AMBUSH');
  const moved = result.events.some((event) => event.type === 'HERO_MOVED');
  return { ok: true, moved, ambush: ambushed ? result.engagement : null, changed };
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

function syncWorldTiles(
  map: HexMapModel,
  boardId: string | null,
  result: WorldCommandResult,
): IHexCoordinates[] {
  const changed = applyTileDiffs(map, result.tileDiffs, servedGameOf(map));
  const redraw = new Map(changed.map((at) => [coordinateKey(at), at]));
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

export function applyWorldResult(
  map: HexMapModel,
  result: WorldCommandResult,
  deps: ReplayDeps,
): IHexCoordinates[] {
  const changed = syncWorldTiles(map, servedGameOf(map).boardIdOf(toRaw(map)), result);
  replayEffects(result.effects, deps);
  return changed;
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
      (tile.tokenId === null &&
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
  via: { kind: 'exit' } | { kind: 'gate'; coordinates: IHexCoordinates },
): Promise<WorldCommandResult> {
  if (!(await ensurePresence(at))) return refusedWorldCommand(HERO_ELSEWHERE, at.mapId);
  const body =
    via.kind === 'exit'
      ? via
      : {
          kind: 'gate',
          coordinates: {
            columnIndex: via.coordinates.columnIndex,
            rowIndex: via.coordinates.rowIndex,
          },
        };
  return sendWorldCommand('WORLD_TRAVEL', { expectedMapId: at.mapId, via: body });
}

export function installTravelledWorlds(result: WorldCommandResult): LocationKey | null {
  if (!result.ok) return null;
  const { travel } = result;
  if (travel) forgetServerWorld(DELVE_LOCATION);
  for (const entry of [travel, ...(result.touched ?? [])]) {
    if (entry) cacheServerWorld(entry.locationKey, JSON.stringify(entry.world));
  }
  return travel ? (travel.locationKey as LocationKey) : null;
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
