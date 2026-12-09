import type { Actor, ActorCommand } from '../actors/actor-command';
import type { BattleAction } from './battle-commands';
import type { BattleCreature, BattleState } from './battle-state';
import { reject, type BattleRejection } from './battle-rejection';
import { collectRefusal } from './collect';
import { participantById } from './participants';

export interface NextSignal {
  kind: 'next';
}

export const NEXT: NextSignal = { kind: 'next' };

export type BattleCommandAction = BattleAction | NextSignal;

export interface BattleActorCommand extends ActorCommand<BattleCommandAction> {
  atMs: number;
}

export type TurnGrant =
  { kind: 'next' } | { kind: 'act'; participant: BattleCreature; action: BattleAction };

const COLLECT_ONLY_ACTIONS: ReadonlySet<BattleAction['kind']> = new Set([
  'loot-grave',
  'pickup-loot',
]);

const TASK_ACTIONS: ReadonlySet<BattleAction['kind']> = new Set(['answer-task', 'task-timeout']);

const CROUPIER_ACTIONS: ReadonlySet<BattleAction['kind']> = new Set([
  'task-timeout',
  'reaction-timeout',
]);

export function participantTurnRefusal(
  state: BattleState,
  participant: BattleCreature,
  action: BattleAction,
): BattleRejection | null {
  if (state.phase === 'ended') return collectRefusal(state, participant, action);
  if (COLLECT_ONLY_ACTIONS.has(action.kind)) return reject('WRONG_PHASE');
  if (TASK_ACTIONS.has(action.kind)) return state.task ? null : reject('NO_TASK');
  if (state.task) return reject('TASK_OPEN');
  return state.activeId === participant.id ? null : reject('NOT_YOUR_TURN');
}

export function nextRefusal(state: BattleState): BattleRejection | null {
  if (state.phase === 'ended') return reject('BATTLE_ENDED');
  if (state.task) return reject('TASK_OPEN');
  return participantById(state, state.activeId)?.side === 'enemies'
    ? null
    : reject('NOT_YOUR_TURN');
}

function actingParticipant(state: BattleState, actor: Actor): BattleCreature | null {
  switch (actor.kind) {
    case 'PLAYER': {
      const participant = participantById(state, actor.heroId);
      return participant?.side === 'heroes' ? participant : null;
    }
    case 'AI': {
      const participant = participantById(state, state.activeId);
      return participant?.side === 'enemies' ? participant : null;
    }
    case 'CROUPIER':
      return participantById(state, state.task?.creatureId ?? state.activeId);
  }
}

export function grantTurn(
  state: BattleState,
  command: ActorCommand<BattleCommandAction>,
): TurnGrant | BattleRejection {
  const { actor, action } = command;
  if (action.kind === 'next') {
    if (actor.kind !== 'CROUPIER') return reject('NOT_YOUR_TURN');
    return nextRefusal(state) ?? { kind: 'next' };
  }
  if (actor.kind === 'CROUPIER' && !CROUPIER_ACTIONS.has(action.kind))
    return reject('NOT_YOUR_TURN');
  const participant = actingParticipant(state, actor);
  if (!participant) return reject('NOT_YOUR_TURN');
  return participantTurnRefusal(state, participant, action) ?? { kind: 'act', participant, action };
}
