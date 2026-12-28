import type { HandItems, InteractionOption } from '../token-interaction/interaction-options';
import type { ProgressState } from '../aggregates/progress-state';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { isCampLocation } from '../registry/location-key';
import { canTeleport } from '../skills/can-teleport';
import { getHexNeighbors } from '../utils/hex-utils';
import { heroCellOf } from '../world/hero-presence';
import type { ServerWorld, ToolUseOption } from '../world/server-world';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { boardCellsWithTokens } from '../world/token-commands';
import type { BoardCell } from '../boards/board-queries';
import { canPlaceToken, type TokenCells } from '../world/token-cells';
import { worldBattleOpen } from '../world/world-commands';
import { endpointOn } from './state';

const PORTAL = HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT;
const SCROLL = HEXOBJECT_KEYS.HERO_PORTAL;

export function vacantCell(board: TokenCells, cell: BoardCell) {
  return canPlaceToken(cell, PORTAL, board) && board.stackAt(cell).length === 0;
}

export function openingRefusal(world: ServerWorld, progress: ProgressState): string | null {
  if (worldBattleOpen(world)) return 'BATTLE_OPEN';
  if (isCampLocation(world.locationKey)) return 'PORTAL_IN_CAMP';
  if (progress.heroPortal) return 'PORTAL_ALREADY_OPEN';
  return null;
}

export function teleportRefusal({ knowledge, teleport }: ProgressState): 'TELEPORT_LOCKED' | null {
  return canTeleport({ skills: knowledge.skills, devTeleport: teleport })
    ? null
    : 'TELEPORT_LOCKED';
}

export function portalPlaces(world: ServerWorld): IHexCoordinates[] {
  const hero = heroCellOf(world);
  if (!hero) return [];
  const board = boardCellsWithTokens(world.map);
  return getHexNeighbors(hero).filter((at) => {
    const cell = world.map.tileAt(at);
    return cell && board.isExplored(cell) && vacantCell(board, cell);
  });
}

export function toolUsesOf(
  world: ServerWorld,
  progress: ProgressState,
  items: HandItems,
): ToolUseOption[] {
  const scrolls = Object.values(items).flatMap((item) => (item?.key === SCROLL ? [item.id] : []));
  if (!scrolls.length) return [];
  const refusal = openingRefusal(world, progress);
  const places = refusal ? [] : portalPlaces(world);
  return scrolls.map((toolId) =>
    places.length ? { toolId, places } : { toolId, refusal: refusal ?? 'NO_PORTAL_SPACE' },
  );
}

export function portalOptions(
  token: { kind: string; id: string },
  mapId: string,
  heroPortal: ProgressState['heroPortal'],
  options: InteractionOption[],
) {
  if (token.kind !== PORTAL) return options;
  return heroPortal && endpointOn(heroPortal, mapId)?.tokenId === token.id ? options : [];
}
