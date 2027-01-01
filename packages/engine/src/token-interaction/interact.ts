import { EHexActionType } from '../enums/hex-action-type';
import type HexMapModel from '../map/models/hex-map-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { toolsOf } from '../tools/hero-tools';
import { assertNever } from '../utils/assert-never';
import { hexDistance } from '../utils/hex-utils';
import { activeBehaviorOf } from '../world/active-behavior';
import { refuse } from '../world/change-board';
import { explorerOf } from '../world/game-boards';
import { heroCellOf } from '../world/hero-presence';
import { isCovered, tokenCellOf, tokenOnBoard } from '../world/token-commands';
import type { GateTarget, TravelOutcome, TravelRefusal, TravelRun } from '../world/travel-types';
import { worldBattleOpen, type WorldOutcome, type WorldRun } from '../world/world-commands';
import { enterTarget } from './enter-effects';
import { harvestTarget } from './harvest-token';
import {
  matchingInteractions,
  slotTokensOf,
  type BoardAction,
  type TokenInteraction,
} from './interaction-options';
import { openStash } from './open-stash';
import { takeTarget } from './take-token';

interface AllowedInteraction {
  readonly ok: true;
  readonly heroAt: IHexCoordinates;
  readonly target: GateTarget;
}

function visibleToken(map: HexMapModel, id: string) {
  const token = tokenOnBoard(map, id);
  const cell = tokenCellOf(map, id);
  if (!token || !cell || token.concealed) return null;
  return explorerOf(map).isExplored(cell.coordinates) ? { token, cell } : null;
}

function allowedInteraction(
  { world, heroId, inventory }: WorldRun,
  { toolId, targetId, action }: TokenInteraction,
): AllowedInteraction | TravelRefusal {
  const heroAt = heroCellOf(world);
  if (!heroAt) return refuse('NO_POSITION');
  if (worldBattleOpen(world)) return refuse('BATTLE_OPEN');
  const placed = visibleToken(world.map, targetId);
  if (!placed) return refuse('HIDDEN');
  if (hexDistance(heroAt, placed.cell.coordinates) !== 1) return refuse('NOT_ADJACENT');
  if (isCovered(world.map, targetId)) return refuse('TOKEN_COVERED');
  const behavior = activeBehaviorOf(placed.token);
  if (!behavior) return refuse('INVALID_ACTION');
  const target = { token: behavior, cell: placed.cell };
  const slotTokens = slotTokensOf(toolsOf(heroId), inventory.equip);
  const options = matchingInteractions(target.token.hexobjectKey, slotTokens, world.locationKey);
  if (!options.some((option) => option.toolId === toolId && option.action === action))
    return refuse('INVALID_ACTION');
  return { ok: true, heroAt, target };
}

export function interact(
  run: TravelRun,
  interaction: TokenInteraction<EHexActionType.ENTER>,
): TravelOutcome {
  const allowed = allowedInteraction(run, interaction);
  return allowed.ok ? enterTarget(run, allowed.heroAt, allowed.target) : allowed;
}

export function actOnToken(
  run: WorldRun,
  interaction: TokenInteraction<BoardAction>,
): WorldOutcome {
  const allowed = allowedInteraction(run, interaction);
  if (!allowed.ok) return allowed;
  const { action } = interaction;
  switch (action) {
    case EHexActionType.TAKE:
      return takeTarget(run, allowed.target);
    case EHexActionType.OPEN:
      return openStash(run, allowed.target);
    case EHexActionType.CUT:
    case EHexActionType.MINE:
      return harvestTarget(run, allowed.target, action);
    default:
      return assertNever(action);
  }
}
