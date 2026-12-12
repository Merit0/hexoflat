import type { DomainEvent } from '../commands/types';
import { BATTLE_RULES, type BattleRules } from './battle-content';

export const NO_BASE_CRIT_RULES: BattleRules = { ...BATTLE_RULES, heroBaseCrit: 0 };
import type { BattleAction } from './battle-commands';
import type { BattleCreatureView, BattleState } from './battle-state';
import { battleFieldLooks, capableTokens, type BattleHexLook } from './battle-field';
import { type BattleObjectPlacement } from './battle-layout-test-setup';
import { applyBattleCommand } from './apply-battle';
import { creatureById } from './battle-board';
import { isRejection } from './battle-rejection';
import { performAction } from './perform-action';
import { openReaction } from './reaction';
import { strike } from './strike';
import { beginTurn } from './turn';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { BoardField } from '../boards/board-field';
import { reloadedBattle } from './battle-entry-test-setup';
export { battleWith, hexagonBoard, TEST_TOKEN_SECRET } from './battle-entry-test-setup';

export function fieldLooks(field: BoardField): Record<string, BattleHexLook> {
  return battleFieldLooks(field);
}

export function fieldBoulders(field: BoardField): BattleObjectPlacement[] {
  return capableTokens(field, 'pushable').map(({ id, at }) => ({ id, pos: at }));
}

export function hero(
  pos: IHexCoordinates,
  overrides: Partial<BattleCreatureView> = {},
): BattleCreatureView {
  return {
    id: 'hero',
    side: 'heroes',
    kind: 'hero',
    pos,
    hp: 6,
    maxHp: 6,
    weight: 1,
    force: 1,
    hands: {
      right: { key: 'sword', power: 2 },
      left: { key: 'wooden-shield', shieldCapacity: 2 },
    },
    bag: [],
    ...overrides,
  };
}

export function skeleton(
  id: string,
  pos: IHexCoordinates,
  overrides: Partial<BattleCreatureView> = {},
): BattleCreatureView {
  return {
    id,
    side: 'enemies',
    kind: 'skeleton-warrior',
    pos,
    hp: 3,
    maxHp: 3,
    weight: 1,
    force: 1,
    hands: { right: { key: 'bone-blade', power: 2 }, left: null },
    bag: [],
    ...overrides,
  };
}

export function rightAnswer(battle: BattleState): number {
  return battle.task!.options.indexOf(battle.task!.answer);
}

export function wrongAnswer(battle: BattleState): number {
  return battle.task!.options.findIndex((o) => o !== battle.task!.answer);
}

export function giveTurn(battle: BattleState, order: string[]): BattleState {
  battle.order = order;
  battle.draws = Object.fromEntries(order.map((id, i) => [id, order.length - i]));
  battle.turnIndex = 0;
  beginTurn(battle, order[0], BATTLE_RULES);
  return battle;
}

export function heroDoes(
  battle: BattleState,
  action: BattleAction,
  heroId = 'hero',
  atMs = 0,
): { battle: BattleState; events: DomainEvent[] } {
  const result = applyBattleCommand(reloadedBattle(battle), {
    type: 'BATTLE',
    payload: { kind: 'hero', heroId, atMs, action },
  });
  return { battle: rejectionOf(result.events) ? battle : result.battle!, events: result.events };
}

export function enemyTurn(
  battle: BattleState,
  atMs = 0,
): { battle: BattleState; events: DomainEvent[] } {
  const result = applyBattleCommand(reloadedBattle(battle), {
    type: 'BATTLE',
    payload: { kind: 'run-enemy-turn', atMs },
  });
  return { battle: rejectionOf(result.events) ? battle : result.battle!, events: result.events };
}

export function eventTypes(events: DomainEvent[]): string[] {
  return events.map((e) => e.type);
}

export function rejectionOf(events: DomainEvent[]): unknown {
  const refusal = events.find((e) => e.type === 'BATTLE_REJECTED');
  return refusal ? (refusal.payload as { rejected: string }).rejected : null;
}

export function enemyDoes(
  battle: BattleState,
  action: BattleAction,
  enemyId = 's1',
  atMs = 0,
  rules: BattleRules = BATTLE_RULES,
): { battle: BattleState; events: DomainEvent[] } {
  const next = reloadedBattle(battle);
  const result = performAction(next, creatureById(next, enemyId)!, action, atMs, rules);
  if (isRejection(result)) {
    return {
      battle,
      events: [{ type: 'BATTLE_REJECTED', payload: { ...result, action: action.kind } }],
    };
  }
  return { battle: next, events: result };
}

export function strikeOpened(
  battle: BattleState,
  attackerId: string,
  targetId: string,
  hand: 'right' | 'left' = 'right',
  atMs = 0,
): BattleState {
  const next = reloadedBattle(battle);
  const attacker = creatureById(next, attackerId)!;
  const target = creatureById(next, targetId)!;
  const dealt = strike(next, attacker, targetId, hand, BATTLE_RULES);
  if (isRejection(dealt)) throw new Error(`strike refused: ${dealt.rejected}`);
  openReaction(next, attacker, target, hand, atMs, BATTLE_RULES);
  return next;
}
