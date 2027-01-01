import { stockTokenSupply } from '../inventory/stock-token-supply';
import { isEnterableTile } from '../hero-movement/move-planner';
import { hexDistance } from '../utils/hex-utils';
import { applyKnowledgeCommand } from '../knowledge/reducer';
import { applyResetSkills } from '../skills/reset-skills';
import { applySacrificeToSkill } from '../skills/sacrifice-skill';
import type { KnowledgeState } from '../knowledge/state';
import type { KnowledgeCommand, KnowledgeContext } from '../knowledge/commands';
import HexMapModel from '../map/models/hex-map-model';
import type { IActionContext } from '../abstraction/abstract-action';
import type { HeroState } from '../hero-movement/hero-state';
import { applyMoveHero } from '../hero-movement/apply-move-hero';
import type { RngState } from '../utils/random-seeded';
import { assertNever } from '../utils/assert-never';
import { planBoardCrossing } from '../hero-movement/board-crossing';
import {
  HEX_ENGINE_COMMAND_SCHEMAS,
  type HexEngineCommand,
  type CrossExitCommand,
  type ResetSkillsCommand,
  type SacrificeToSkillCommand,
} from './hex-engine-commands';
import type { BoardKind } from '../registry/board-kind';
import type { LocationKey } from '../registry/location-key';
import type { ApplyCommandResult, DomainEvent } from './types';
import type { Engagement } from '../squads/engagement';
import type { InventoryState } from '../inventory/inventory-state';
import type { InventoryContext } from '../inventory/inventory-commands';
import { applyInventoryCommand } from '../inventory/apply-inventory';
import { applyConsumeItem, applyGrantItem, type IInventoryDraft } from '../inventory/apply-stock';
import type { TokenSource } from '../tokens/game-tokens';

export interface HexEngineLocation {
  locationKey: LocationKey;
  mapId: string;
  boardKind: BoardKind;
}

export interface HexEngineState {
  map: HexMapModel;
  heroes: Record<string, HeroState>;
  rngState?: RngState;
  knowledge?: KnowledgeState;
  knowledgeContext?: KnowledgeContext;
  location?: HexEngineLocation;
  engagement?: Engagement;
  inventory?: InventoryState;
  inventoryContext?: InventoryContext;
  tokenSource?: TokenSource;
}

/** Everything applyCommand needs beyond map/now — built by the caller from its own stores/ports. */
export type HexEngineActionContext = IActionContext;

export function applyCommand(
  state: HexEngineState,
  command: HexEngineCommand,
  ctx: HexEngineActionContext,
): ApplyCommandResult<HexEngineState> {
  const schema = HEX_ENGINE_COMMAND_SCHEMAS[command.type];
  const parsed = schema.parse(command);
  const events: DomainEvent[] = [];
  const draft: IInventoryDraft = { current: state.inventory, events: [] };

  switch (parsed.type) {
    case 'KNOWLEDGE':
      events.push(...applyKnowledgeState(state, parsed));
      break;
    case 'RESET_SKILLS':
      events.push(...applyResetState(state, parsed));
      break;
    case 'SACRIFICE_TO_SKILL':
      events.push(...applySacrificeState(state, parsed));
      break;
    case 'MOVE_HERO':
      events.push(...applyMoveHero(state, parsed.payload));
      break;

    case 'CROSS_EXIT':
      events.push(applyCrossExit(state, parsed.payload, ctx));
      break;

    case 'MOVE_ITEM':
    case 'AUTO_PLACE_ITEM':
    case 'STORE_RESOURCES':
    case 'SORT_STASH':
    case 'UNLOCK_STASH_CHEST': {
      const result = applyInventoryCommand(state.inventory, parsed, state.inventoryContext);
      draft.current = result.inventory;
      events.push(...result.events);
      break;
    }

    case 'GRANT_ITEM':
    case 'CONSUME_ITEM': {
      const result =
        parsed.type === 'GRANT_ITEM'
          ? applyGrantItem(
              state.inventory,
              parsed,
              stockTokenSupply(state.inventory, state.tokenSource),
            )
          : applyConsumeItem(state.inventory, parsed);
      draft.current = result.inventory;
      events.push(...result.events);
      break;
    }

    default:
      return assertNever(parsed);
  }

  if (draft.current !== state.inventory) state.inventory = draft.current;
  events.push(...draft.events);
  return { state, events };
}

function applyResetState(state: HexEngineState, command: ResetSkillsCommand): DomainEvent[] {
  if (!state.knowledge || !state.knowledgeContext) {
    return [{ type: 'SKILL_REJECTED', payload: { reason: 'Missing authoritative context' } }];
  }
  return applyResetSkills(state.knowledge, state.knowledgeContext, command.payload);
}

function applySacrificeState(
  state: HexEngineState,
  command: SacrificeToSkillCommand,
): DomainEvent[] {
  if (!state.knowledge || !state.knowledgeContext) {
    return [{ type: 'SKILL_REJECTED', payload: { reason: 'Missing authoritative context' } }];
  }
  return applySacrificeToSkill(state.knowledge, state.knowledgeContext, command.payload);
}

function applyKnowledgeState(state: HexEngineState, command: KnowledgeCommand): DomainEvent[] {
  if (!state.knowledge || !state.knowledgeContext) {
    return [{ type: 'KNOWLEDGE_REJECTED', payload: { reason: 'Missing authoritative context' } }];
  }
  const { action } = command.payload;
  if (action.kind === 'step') {
    const heroHex = state.knowledgeContext.coordinates;
    if (
      !heroHex ||
      !action.target ||
      hexDistance(heroHex, action.target) !== 1 ||
      !isEnterableTile(state.map, action.target)
    ) {
      return [{ type: 'KNOWLEDGE_REJECTED', payload: { reason: 'Invalid movement step' } }];
    }
  }
  return applyKnowledgeCommand(state.knowledge, command, state.knowledgeContext);
}

function applyCrossExit(
  state: HexEngineState,
  payload: CrossExitCommand['payload'],
  ctx: HexEngineActionContext,
): DomainEvent {
  const { heroId, from } = payload;
  const hero = state.heroes[heroId];
  if (!hero) return { type: 'BOARD_EXIT_REJECTED', payload: { heroId, reason: 'HERO_NOT_FOUND' } };

  const plan = planBoardCrossing(state.map, hero.coordinates, from, {
    combatActive: ctx.worldMap.combatActive,
  });
  if (!plan.ok) return { type: 'BOARD_EXIT_REJECTED', payload: { heroId, reason: plan.reason } };

  if (plan.crossing.restingSpot) hero.coordinates = { ...plan.crossing.restingSpot };
  return { type: 'BOARD_EXITED', payload: { heroId, ...plan.crossing } };
}
