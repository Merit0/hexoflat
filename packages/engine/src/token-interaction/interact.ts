import { EHexActionType } from '../enums/hex-action-type';
import type HexMapModel from '../map/models/hex-map-model';
import { toolsOf } from '../tools/hero-tools';
import { assertNever } from '../utils/assert-never';
import { hexDistance } from '../utils/hex-utils';
import { refuse } from '../world/change-board';
import { explorerOf } from '../world/game-boards';
import { heroCellOf } from '../world/hero-presence';
import { isCovered, tokenCellOf, tokenOnBoard } from '../world/token-commands';
import type { TravelOutcome, TravelRun } from '../world/travel-types';
import { worldBattleOpen } from '../world/world-commands';
import { enterTarget } from './enter-effects';
import { interactionOptions, slotTokensOf, type TokenInteraction } from './interaction-options';

function visibleToken(map: HexMapModel, id: string) {
  const token = tokenOnBoard(map, id);
  const cell = tokenCellOf(map, id);
  if (!token || !cell || token.concealed) return null;
  return explorerOf(map).isExplored(cell.coordinates) ? { token, cell } : null;
}

export function interact(
  run: TravelRun,
  { toolId, targetId, action }: TokenInteraction,
): TravelOutcome {
  const { world, heroId, inventory } = run;
  const heroAt = heroCellOf(world);
  if (!heroAt) return refuse('NO_POSITION');
  if (worldBattleOpen(world)) return refuse('BATTLE_OPEN');
  const target = visibleToken(world.map, targetId);
  if (!target) return refuse('HIDDEN');
  if (hexDistance(heroAt, target.cell.coordinates) !== 1) return refuse('NOT_ADJACENT');
  if (isCovered(world.map, targetId)) return refuse('TOKEN_COVERED');
  const slotTokens = slotTokensOf(toolsOf(heroId), inventory.equip);
  const options = interactionOptions(target.token.hexobjectKey, slotTokens);
  if (!options.some((option) => option.toolId === toolId && option.action === action))
    return refuse('INVALID_ACTION');
  switch (action) {
    case EHexActionType.ENTER:
      return enterTarget(run, heroAt, target);
    default:
      return assertNever(action);
  }
}
