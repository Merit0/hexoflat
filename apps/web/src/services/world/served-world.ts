import { cellCoordinatesSchema } from '@hexoflat/engine/world/server-world';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { routeToLocation } from '@/services/world/location-navigator';
import { InvalidWorldResponseError } from '@/services/inventory/world-command-result';
import { DELVE_LOCATION } from '@hexoflat/engine/registry/location-key';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import type { LocationKey } from '@hexoflat/engine/registry/world-map-registry';
import type { WorldWalk } from '@hexoflat/engine/world/server-world';
import type { Interaction } from '@hexoflat/engine/token-interaction/interact';
import {
  InvalidBoardSnapshotError,
  parseBoardSnapshot,
  type BoardSnapshot,
} from './board-snapshot';
import { fetchWorldDocument } from '@/services/player/world-cache';
import {
  ensurePresence,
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
type PortalPlayback = (board: BoardSnapshot, target: string | IHexCoordinates) => Promise<void>;
let playPortal: PortalPlayback | undefined;

export function registerPortalPlayback(play: PortalPlayback) {
  playPortal = play;
  return () => {
    if (playPortal === play) playPortal = undefined;
  };
}

export function registerWalkPlayback(play: WalkPlayback): () => void {
  playWalk = play;
  return () => {
    if (playWalk === play) playWalk = undefined;
  };
}

export type WalkCommand =
  | { type: 'WORLD_MOVE_TO' | 'REQUEST_EFFORT_STEP'; payload: { target: IHexCoordinates } }
  | { type: 'ANSWER_EFFORT_STEP'; payload: { challengeId: string; answer: number } };
export type InteractCommand = { type: 'WORLD_INTERACT'; payload: Interaction };

export function refusedStep(code: string | undefined): ServerStepOutcome {
  return { kind: 'rejected', ok: false, code, moved: false };
}

export async function walkOnServerWorld(
  at: { locationKey: LocationKey; mapId: string; heldBoard(): BoardSnapshot | null },
  { type, payload }: WalkCommand | InteractCommand,
  apply: (result: AppliedWorldCommandResult) => WalkDestination,
): Promise<ServerStepOutcome> {
  if (!(await ensurePresence(at))) return refusedStep(HERO_ELSEWHERE);
  const result = await sendWorldCommand(type, { expectedMapId: at.mapId, ...payload });
  if (result.ok && type === 'WORLD_MOVE_TO' && !result.walk) {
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
  const exit = result.events.find((event) => event.type === 'HERO_PORTAL_CROSSED');
  if (
    !result.replayed &&
    result.travel &&
    type === 'WORLD_INTERACT' &&
    payload.action === EHexActionType.ENTER &&
    board.tokens.some(
      (token) =>
        token.id === payload.targetId && token.kind === HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT,
    )
  ) {
    await playPortal?.(board, payload.targetId);
    if (!at.heldBoard()) {
      keepStaleAnswer(result);
      return refusedStep(MAP_MISMATCH);
    }
  }
  const walk = result.walk;
  const playback = !result.replayed && walk?.steps.length ? playWalk : undefined;
  const commit = () => apply(result);
  const destination = playback && walk ? await playback(board, walk.steps, commit) : commit();
  if (playback && (destination ? heldLocationKey() !== destination : !at.heldBoard())) {
    return refusedStep(MAP_MISMATCH);
  }
  if (destination) await routeToLocation(destination);
  if (destination && !result.replayed && exit && result.travel) {
    const cell = cellCoordinatesSchema.parse(exit.payload);
    await playPortal?.(parseBoardSnapshot(result.travel.world), cell);
  }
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

export interface ReplayDeps {
  events: { push(source: string, text: string, type?: 'ACTION'): void };
  hero: { hero: { name: string } };
}

export function replayEffects(effects: WorldCommandResult['effects'], deps: ReplayDeps): void {
  for (const effect of effects) {
    deps.events.push(effect.source || deps.hero.hero.name || 'Hero', effect.text, 'ACTION');
  }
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
