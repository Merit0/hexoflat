import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import type { Interaction } from '@hexoflat/engine/token-interaction/interaction-options';
import { cellCoordinatesSchema } from '@hexoflat/engine/world/server-world';
import type { AppliedWorldCommandResult } from '@/services/inventory/world-command-result';
import { parseBoardSnapshot, type BoardSnapshot } from './board-snapshot';

type PortalAnimation = (board: BoardSnapshot, target: string | IHexCoordinates) => Promise<void>;
let animatePortal: PortalAnimation | undefined;

export function registerPortalAnimation(animate: PortalAnimation): () => void {
  animatePortal = animate;
  return () => {
    if (animatePortal === animate) animatePortal = undefined;
  };
}

export async function animatePortalEntry(
  board: BoardSnapshot,
  interaction: Interaction,
  { replayed, travel }: AppliedWorldCommandResult,
): Promise<void> {
  if (replayed || !travel || interaction.action !== EHexActionType.ENTER) return;
  const { targetId } = interaction;
  const isHeroPortal = board.tokens.some(
    ({ id, kind }) => id === targetId && kind === HEXOBJECT_KEYS.HERO_PORTAL_ENDPOINT,
  );
  if (isHeroPortal) await animatePortal?.(board, targetId);
}

export async function animatePortalArrival({
  replayed,
  travel,
  events,
}: AppliedWorldCommandResult): Promise<void> {
  const crossed = events.find(({ type }) => type === 'HERO_PORTAL_CROSSED');
  if (replayed || !travel || !crossed) return;
  await animatePortal?.(
    parseBoardSnapshot(travel.world),
    cellCoordinatesSchema.parse(crossed.payload),
  );
}
