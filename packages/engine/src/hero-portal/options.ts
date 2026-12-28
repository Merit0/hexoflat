import type { HandItems, InteractionOption } from '../token-interaction/interaction-options';
import { analyseInteraction } from '../token-interaction/analyse-interaction';
import { getMeta } from '../content/content-accessors';
import type { ProgressState } from '../aggregates/progress-state';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { isCampLocation } from '../registry/location-key';
import { getHexNeighbors } from '../utils/hex-utils';
import { heroCellOf } from '../world/hero-presence';
import type { ServerWorld } from '../world/server-world';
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

function returnTargets(world: ServerWorld, progress: ProgressState) {
  const hero = heroCellOf(world);
  if (
    !hero ||
    isCampLocation(world.locationKey) ||
    progress.returnPair ||
    !progress.teleport ||
    worldBattleOpen(world)
  )
    return [];
  const board = boardCellsWithTokens(world.map);
  return getHexNeighbors(hero).filter((at) => {
    const cell = world.map.tileAt(at);
    return cell && board.isExplored(cell) && vacantCell(board, cell);
  });
}

export function cellOptions(world: ServerWorld, progress: ProgressState, items: HandItems) {
  const scrolls = Object.values(items).flatMap((item) => (item?.key === SCROLL ? [item.id] : []));
  if (!scrolls.length) return [];
  const [action] = analyseInteraction(getMeta(SCROLL), null);
  if (!action) return [];
  const cells = returnTargets(world, progress);
  return scrolls.flatMap((toolId) => cells.map((cell) => ({ toolId, action, cell })));
}

export function portalOptions(
  token: { kind: string; id: string },
  mapId: string,
  pair: ProgressState['returnPair'],
  options: InteractionOption[],
) {
  if (token.kind !== PORTAL) return options;
  return pair && endpointOn(pair, mapId)?.tokenId === token.id ? options : [];
}
