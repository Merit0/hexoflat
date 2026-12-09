import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../commands/types';
import type { BattleAction } from './battle-commands';
import type { BattleState } from './battle-state';
import { applyBattleCommand } from './apply-battle';
import {
  battleWith,
  enemyTurn,
  eventTypes,
  giveTurn,
  hero,
  heroDoes,
  rejectionOf,
  skeleton,
} from './battle-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { participantsOf, handsOf, shieldsOf } from './participants';

const CENTRE = { columnIndex: 9, rowIndex: 8 };
const EAST = { columnIndex: 10, rowIndex: 8 };
const WEST = { columnIndex: 8, rowIndex: 8 };
const FAR_EAST = { columnIndex: 12, rowIndex: 8 };
const FAR_WEST = { columnIndex: 6, rowIndex: 8 };
const SHIELDED = { left: { key: 'wooden-shield', shieldCapacity: 2 } };

function bytes(battle: BattleState | undefined): string {
  return JSON.stringify(battle);
}

function heroCommand(battle: BattleState, action: BattleAction, heroId = 'hero', atMs = 0) {
  return applyBattleCommand(battle, {
    type: 'BATTLE',
    payload: { kind: 'hero', heroId, atMs, action },
  });
}

function nextCommand(battle: BattleState, atMs = 0) {
  return applyBattleCommand(battle, { type: 'BATTLE', payload: { kind: 'run-enemy-turn', atMs } });
}

function startedTurns(events: DomainEvent[]): string[] {
  return events
    .filter((event) => event.type === 'TURN_STARTED')
    .map((event) => (event.payload as { creatureId: string }).creatureId);
}

function apart(): BattleState {
  return battleWith([
    hero(CENTRE),
    skeleton('s1', FAR_EAST),
    skeleton('s2', FAR_WEST, { kind: 'skeleton-archer' }),
  ]);
}

function heroBesideEnemy(order: string[], enemy = {}): BattleState {
  return giveTurn(battleWith([hero(CENTRE), skeleton('s1', EAST, enemy)]), order);
}

function heroDefending(): BattleState {
  return enemyTurn(heroBesideEnemy(['s1', 'hero'])).battle;
}

describe('REQ-SYS-01 turns (characterization)', () => {
  it('REQ-SYS-01 the first turn and every next turn follow the initiative order', () => {
    let battle = apart();
    const seen = [battle.activeId];
    for (let i = 0; i < 12 && battle.phase !== 'ended'; i++) {
      const active = participantsOf(battle).find((c) => c.id === battle.activeId)!;
      const heroAction: BattleAction =
        battle.phase === 'defend' ? { kind: 'take-hit' } : { kind: 'end-turn' };
      const step = active.side === 'heroes' ? heroDoes(battle, heroAction) : enemyTurn(battle);
      seen.push(...startedTurns(step.events));
      battle = step.battle;
    }
    const order = apart().order;
    expect(seen).toEqual([...order, ...order, ...order].slice(0, seen.length));
    expect(seen.length).toBeGreaterThan(order.length);
  });

  it('REQ-SYS-01 a hero acting in an enemy turn is refused NOT_YOUR_TURN', () => {
    const battle = heroBesideEnemy(['s1', 'hero']);
    const result = heroCommand(battle, { kind: 'end-turn' });
    expect(rejectionOf(result.events)).toBe('NOT_YOUR_TURN');
  });

  it('REQ-SYS-01 a command for a participant that is no hero is refused NOT_YOUR_TURN', () => {
    const battle = heroBesideEnemy(['s1', 'hero']);
    const result = heroCommand(battle, { kind: 'end-turn' }, 's1');
    expect(rejectionOf(result.events)).toBe('NOT_YOUR_TURN');
  });

  it('REQ-SYS-01 the next signal in a hero turn is refused NOT_YOUR_TURN', () => {
    const battle = heroBesideEnemy(['hero', 's1']);
    expect(rejectionOf(nextCommand(battle).events)).toBe('NOT_YOUR_TURN');
  });

  it('REQ-SYS-01 the AI does not act when its turn starts, only after the next signal', () => {
    const battle = heroBesideEnemy(['hero', 's1']);
    const ended = heroDoes(battle, { kind: 'end-turn' });
    expect(eventTypes(ended.events)).toEqual(['TURN_ENDED', 'TURN_STARTED']);
    expect(ended.battle.activeId).toBe('s1');
    const next = enemyTurn(ended.battle);
    expect(next.events).toMatchSnapshot();
  });

  it('REQ-SYS-01 the AI defends inside the hero strike command', () => {
    const battle = heroBesideEnemy(['hero', 's1'], {
      hands: { ...handsOf(skeleton('s', EAST)), ...SHIELDED },
    });
    const struck = heroDoes(battle, { kind: 'strike', targetId: 's1', hand: 'right' });
    expect(struck.events).toMatchSnapshot();
    expect(struck.battle.activeId).toBe('hero');
  });

  it('REQ-SYS-01 the AI strike opens a reaction and gives the hero the defend phase', () => {
    const battle = heroDefending();
    expect(battle.phase).toBe('defend');
    expect(battle.activeId).toBe('hero');
    expect(shieldsOf(battle)).toEqual([]);
  });

  it('REQ-SYS-01 shields are placed, removed and dropped by take-hit', () => {
    const battle = heroDefending();
    const ring = battle.pending[0].ring;
    const placed = heroDoes(battle, { kind: 'place-shield', hex: ring[0] });
    expect(shieldsOf(placed.battle)).toEqual([ring[0]]);
    const removed = heroDoes(placed.battle, { kind: 'remove-shield', hex: ring[0] });
    expect(shieldsOf(removed.battle)).toEqual([]);
    const again = heroDoes(removed.battle, { kind: 'place-shield', hex: ring[1] });
    const hit = heroDoes(again.battle, { kind: 'take-hit' });
    expect([placed, removed, again, hit].map((step) => step.events)).toMatchSnapshot();
    expect(shieldsOf(hit.battle)).toEqual([]);
    expect(hit.battle.activeId).toBe('s1');
  });
});

type Case = [string, () => BattleState, (battle: BattleState) => ReturnType<typeof heroCommand>];

const outside: IHexCoordinates = { columnIndex: 0, rowIndex: 0 };

const REFUSALS: Case[] = [
  [
    'NOT_YOUR_TURN',
    () => heroBesideEnemy(['s1', 'hero']),
    (b) => heroCommand(b, { kind: 'end-turn' }),
  ],
  [
    'NOT_YOUR_TURN',
    () => heroBesideEnemy(['s1', 'hero']),
    (b) => heroCommand(b, { kind: 'end-turn' }, 'nobody'),
  ],
  ['NOT_YOUR_TURN', () => heroBesideEnemy(['hero', 's1']), (b) => nextCommand(b)],
  [
    'NOT_ADJACENT',
    () => heroBesideEnemy(['hero', 's1']),
    (b) => heroCommand(b, { kind: 'move', hex: FAR_WEST }),
  ],
  [
    'HEX_BLOCKED',
    () => heroBesideEnemy(['hero', 's1']),
    (b) => heroCommand(b, { kind: 'move', hex: EAST }),
  ],
  [
    'NOT_AN_ENEMY',
    () => heroBesideEnemy(['hero', 's1']),
    (b) => heroCommand(b, { kind: 'strike', targetId: 'hero', hand: 'right' }),
  ],
  [
    'NOTHING_TO_UNDO',
    () => heroBesideEnemy(['hero', 's1']),
    (b) => heroCommand(b, { kind: 'undo-step' }),
  ],
  [
    'WRONG_PHASE',
    () => heroBesideEnemy(['hero', 's1']),
    (b) => heroCommand(b, { kind: 'place-shield', hex: WEST }),
  ],
  [
    'WRONG_PHASE',
    () => heroBesideEnemy(['hero', 's1']),
    (b) => heroCommand(b, { kind: 'take-hit' }),
  ],
  [
    'WRONG_PHASE',
    () => heroBesideEnemy(['hero', 's1']),
    (b) => heroCommand(b, { kind: 'aim', hex: WEST }),
  ],
  [
    'NO_TASK',
    () => heroBesideEnemy(['hero', 's1']),
    (b) => heroCommand(b, { kind: 'answer-task', option: 0 }),
  ],
  [
    'NO_SUCH_ITEM',
    () => heroBesideEnemy(['hero', 's1']),
    (b) => heroCommand(b, { kind: 'swap-item', hand: 'right', bagIndex: 3 }),
  ],
  [
    'NOT_USABLE',
    () => heroBesideEnemy(['hero', 's1']),
    (b) => heroCommand(b, { kind: 'use-item', hand: 'right' }),
  ],
  [
    'NO_SUCH_ITEM',
    () => heroBesideEnemy(['hero', 's1']),
    (b) => heroCommand(b, { kind: 'set-hands', right: 'no-such-item', left: null }),
  ],
  [
    'INSUFFICIENT_WILL',
    () => {
      const battle = heroBesideEnemy(['hero', 's1']);
      battle.turnWill = 0;
      return battle;
    },
    (b) => heroCommand(b, { kind: 'move', hex: WEST }),
  ],
  ['WRONG_PHASE', () => heroDefending(), (b) => heroCommand(b, { kind: 'move', hex: WEST })],
  [
    'NOT_IN_RING',
    () => heroDefending(),
    (b) => heroCommand(b, { kind: 'place-shield', hex: outside }),
  ],
  [
    'NO_SHIELD_THERE',
    () => heroDefending(),
    (b) => heroCommand(b, { kind: 'remove-shield', hex: WEST }),
  ],
  [
    'SHIELD_ALREADY_PLACED',
    () => {
      const battle = heroDefending();
      return heroDoes(battle, { kind: 'place-shield', hex: battle.pending[0].ring[0] }).battle;
    },
    (b) => heroCommand(b, { kind: 'place-shield', hex: b.pending[0].ring[0] }),
  ],
  ['NOT_YOUR_TURN', () => heroDefending(), (b) => nextCommand(b)],
  [
    'WINDOW_CLOSED',
    () => heroDefending(),
    (b) => heroCommand(b, { kind: 'place-shield', hex: b.pending[0].ring[0] }, 'hero', 10_000_000),
  ],
  [
    'BATTLE_ENDED',
    () => {
      const battle = heroBesideEnemy(['s1', 'hero']);
      battle.phase = 'ended';
      return battle;
    },
    (b) => nextCommand(b),
  ],
];

describe('REQ-SYS-02 a refused command changes nothing (characterization)', () => {
  it.each(REFUSALS)('REQ-SYS-02 %s leaves the battle byte-identical', (code, setup, act) => {
    const battle = setup();
    const before = bytes(battle);
    const result = act(battle);
    expect(rejectionOf(result.events)).toBe(code);
    expect(bytes(battle)).toBe(before);
    expect(bytes(result.battle)).toBe(before);
  });
});
