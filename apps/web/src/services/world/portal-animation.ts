import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import type { Interaction } from '@hexoflat/engine/token-interaction/interaction-options';
import { hexDistance } from '@hexoflat/engine/utils/hex-utils';
import { cellCoordinatesSchema, shownKindOf } from '@hexoflat/engine/world/server-world';
import type { AppliedWorldCommandResult } from '@/services/inventory/world-command-result';
import { heroCellOn, parseBoardSnapshot, type BoardSnapshot } from './board-snapshot';

export const VORTEX_PORTAL_KINDS = [
  HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT,
  HEXOBJECT_KEYS.HEAVEN_PORTAL,
] as const;
export type VortexPortalKind = (typeof VORTEX_PORTAL_KINDS)[number];

type PortalAnimation = (board: BoardSnapshot, target: string | IHexCoordinates) => Promise<void>;
let animatePortal: PortalAnimation | undefined;

export function registerPortalAnimation(animate: PortalAnimation): () => void {
  animatePortal = animate;
  return () => {
    if (animatePortal === animate) animatePortal = undefined;
  };
}

function enteredVortex(board: BoardSnapshot, interaction: Interaction) {
  if (interaction.action !== EHexActionType.ENTER) return undefined;
  const target = board.tokens.find(({ id }) => id === interaction.targetId);
  const kind = VORTEX_PORTAL_KINDS.find((known) => !!target && known === shownKindOf(target));
  return target && kind ? { id: target.id, kind } : undefined;
}

function arrivalCell(
  kind: VortexPortalKind,
  board: BoardSnapshot,
  { events }: AppliedWorldCommandResult,
): IHexCoordinates | undefined {
  const crossed = events.find(({ type }) => type === 'HERO_PORTAL_CROSSED');
  if (crossed) return cellCoordinatesSchema.parse(crossed.payload);
  const hero = heroCellOn(board);
  return board.tokens.find(
    (token) => shownKindOf(token) === kind && !!hero && hexDistance(token.coordinates, hero) === 1,
  )?.coordinates;
}

export async function animatePortalEntry(
  board: BoardSnapshot,
  interaction: Interaction,
  { replayed, travel }: AppliedWorldCommandResult,
): Promise<void> {
  const portal = enteredVortex(board, interaction);
  if (replayed || !travel || !portal) return;
  await animatePortal?.(board, portal.id);
}

export async function animatePortalArrival(
  left: BoardSnapshot,
  interaction: Interaction,
  result: AppliedWorldCommandResult,
): Promise<void> {
  const portal = enteredVortex(left, interaction);
  if (result.replayed || !result.travel || !portal) return;
  const board = parseBoardSnapshot(result.travel.world);
  const cell = arrivalCell(portal.kind, board, result);
  if (cell) await animatePortal?.(board, cell);
}
