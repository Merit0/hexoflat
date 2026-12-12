import type { DomainEvent } from '../commands/types';
import { AI_ACTOR, CROUPIER_ACTOR, playerActor } from '../actors/actor-command';
import { BATTLE_RULES, type BattleRules } from './battle-content';
import type { BattleAction, FightCommand } from './battle-commands';
import type { BattleState } from './battle-state';
import { isRejection, reject, type BattleRejection } from './battle-rejection';
import { actionRefusal, applyAction } from './perform-action';
import { projectBattleForViewer } from './projection';
import { nextEnemyAction } from './ai/enemy-ai';
import type { CollectContext } from './collect';
import { grantTurn, NEXT, type BattleActorCommand } from './battle-turn-system';
import { battleBoardStore, participantById } from './participants';

const MAX_ENEMY_ACTIONS = 64;
const MAX_REACTION_ACTIONS = 8;

export interface BattleResult {
  battle: BattleState;
  events: DomainEvent[];
}

function rejected(battle: BattleState, refusal: BattleRejection, action: string): BattleResult {
  return { battle, events: [{ type: 'BATTLE_REJECTED', payload: { ...refusal, action } }] };
}

function aiActs(
  state: BattleState,
  action: BattleAction,
  fallback: BattleAction,
  atMs: number,
  rules: BattleRules,
): DomainEvent[] {
  const result = act(state, { actor: AI_ACTOR, action, atMs }, rules);
  if (!isRejection(result)) return result;
  return act(state, { actor: AI_ACTOR, action: fallback, atMs }, rules) as DomainEvent[];
}

function aiReacts(state: BattleState, atMs: number, rules: BattleRules): DomainEvent[] {
  const events: DomainEvent[] = [];
  for (
    let i = 0;
    i < MAX_REACTION_ACTIONS && state.reaction?.stage === 'block' && state.phase !== 'ended';
    i++
  ) {
    const defender = participantById(state, state.activeId);
    if (!defender || defender.side !== 'enemies' || state.task) break;
    const action = nextEnemyAction(projectBattleForViewer(state, 'enemies'), rules);
    events.push(...aiActs(state, action, { kind: 'take-hit' }, atMs, rules));
  }
  return events;
}

function stillActing(state: BattleState, enemyId: string): boolean {
  return state.activeId === enemyId && state.phase !== 'ended' && !state.task;
}

function aiTurn(state: BattleState, atMs: number, rules: BattleRules): DomainEvent[] {
  const enemyId = state.activeId;
  const events: DomainEvent[] = [];
  for (let i = 0; i < MAX_ENEMY_ACTIONS && stillActing(state, enemyId); i++) {
    const action = nextEnemyAction(projectBattleForViewer(state, 'enemies'), rules);
    events.push(...aiActs(state, action, { kind: 'end-turn' }, atMs, rules));
  }
  return events;
}

function act(
  state: BattleState,
  command: BattleActorCommand,
  rules: BattleRules,
  ctx: CollectContext = {},
): DomainEvent[] | BattleRejection {
  const granted = grantTurn(state, command);
  if (isRejection(granted)) return granted;
  if (granted.kind === 'next') return aiTurn(state, command.atMs, rules);
  const { participant, action } = granted;
  const refused = actionRefusal(state, action, command.atMs, rules);
  if (refused) return refused;
  const result = applyAction(state, participant, action, command.atMs, rules, ctx);
  if (isRejection(result) || command.actor.kind !== 'PLAYER') return result;
  return [...result, ...aiReacts(state, command.atMs, rules)];
}

export function actInBattle(
  state: BattleState,
  command: BattleActorCommand,
  rules: BattleRules = BATTLE_RULES,
  ctx: CollectContext = {},
): DomainEvent[] | BattleRejection {
  if (ctx.game && ctx.game !== battleBoardStore(state).game)
    throw new Error('BATTLE_GAME_MISMATCH');
  if (command.actor.kind === 'AI') return reject('NOT_YOUR_TURN');
  return act(state, command, rules, ctx);
}

function actorCommandOf(payload: FightCommand['payload']): BattleActorCommand {
  return payload.kind === 'hero'
    ? { actor: playerActor(payload.heroId), action: payload.action, atMs: payload.atMs }
    : { actor: CROUPIER_ACTOR, action: NEXT, atMs: payload.atMs };
}

export function applyBattleCommand(
  battle: BattleState | undefined,
  command: FightCommand,
  rules: BattleRules = BATTLE_RULES,
  ctx: CollectContext = {},
): BattleResult | { battle: undefined; events: DomainEvent[] } {
  if (!battle) {
    return { battle, events: [{ type: 'BATTLE_REJECTED', payload: { rejected: 'NO_BATTLE' } }] };
  }
  const { payload } = command;
  const label = payload.kind === 'hero' ? payload.action.kind : 'run-enemy-turn';
  const result = actInBattle(battle, actorCommandOf(payload), rules, ctx);
  return isRejection(result) ? rejected(battle, result, label) : { battle, events: result };
}
