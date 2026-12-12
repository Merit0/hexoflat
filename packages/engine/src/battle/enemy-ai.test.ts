import { reloadedBattle } from './battle-entry-test-setup';
import { describe, expect, it } from 'vitest';
import { BATTLE_RULES } from './battle-content';
import { enemyCreature } from './battle-catalogue';
import type { BattleCreatureView, BattleState } from './battle-state';
import type { BattleHexLook } from './battle-field';
import { battleDistance, sameHex, BATTLE_CENTRE } from './hex-battle-geom';
import {
  battleWith,
  enemyTurn,
  eventTypes,
  giveTurn,
  hero,
  heroDoes,
  hexagonBoard,
  rejectionOf,
  strikeOpened,
} from './battle-test-setup';
import { nextEnemyAction } from './ai/enemy-ai';
import { projectBattleForViewer } from './projection';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import { handsOf, positionOf, participantsOf, moveParticipant } from './participants';

function enemyFirst(
  creatures: BattleCreatureView[],
  terrain: Record<string, BattleHexLook> = {},
): BattleState {
  const enemy = creatures.find((c) => c.side === 'enemies')!;
  return giveTurn(battleWith(creatures, hexagonBoard(4, terrain)), [
    enemy.id,
    ...creatures.filter((c) => c !== enemy).map((c) => c.id),
  ]);
}

function decide(battle: BattleState) {
  return nextEnemyAction(projectBattleForViewer(battle, 'enemies'), BATTLE_RULES);
}

function moves(events: { type: string; payload: unknown }[]) {
  return events
    .filter((e) => e.type === 'CREATURE_MOVED')
    .map((e) => (e.payload as { to: unknown }).to);
}

describe('REQ-BTL-010 archer', () => {
  const archer = (pos = { columnIndex: 12, rowIndex: 8 }) =>
    enemyCreature('skeleton-archer', 'a1', pos);

  it('shoots from two or three hexes, with an arc of three hexes facing the archer', () => {
    const battle = enemyFirst([
      hero({ columnIndex: 9, rowIndex: 8 }),
      archer({ columnIndex: 12, rowIndex: 8 }),
    ]);
    const { battle: after } = enemyTurn(battle);
    const strike = after.pending[0];
    expect(strike.ring).toHaveLength(3);
    expect(strike.ring).toContainEqual({ columnIndex: 10, rowIndex: 8 });
    expect(strike.fromHex).toEqual({ columnIndex: 10, rowIndex: 8 });
  });

  it('walks into range before shooting, keeping Will for the shot', () => {
    const { battle, events } = enemyTurn(
      enemyFirst([hero({ columnIndex: 7, rowIndex: 8 }), archer({ columnIndex: 13, rowIndex: 8 })]),
    );
    expect(moves(events).length).toBeGreaterThan(0);
    expect(eventTypes(events)).toContain('STRIKE_DEALT');
    expect(battle.pending).toHaveLength(1);
  });

  it('never shoots point-blank: it steps away first', () => {
    const { events } = enemyTurn(
      enemyFirst([hero({ columnIndex: 9, rowIndex: 8 }), archer({ columnIndex: 10, rowIndex: 8 })]),
    );
    expect(eventTypes(events).slice(0, 2)).toEqual(['CREATURE_MOVED', 'STRIKE_DEALT']);
    expect(
      battleDistance(moves(events)[0] as IHexCoordinates, { columnIndex: 9, rowIndex: 8 }),
    ).toBe(2);
  });

  it('refuses a hero-side point-blank shot unless cornered', () => {
    const bowHero = hero(
      { columnIndex: 9, rowIndex: 8 },
      { hands: { right: handsOf(archer()).right, left: null } },
    );
    const open = giveTurn(
      battleWith([
        bowHero,
        enemyCreature('skeleton-warrior', 's1', { columnIndex: 10, rowIndex: 8 }),
      ]),
      ['hero', 's1'],
    );
    expect(
      rejectionOf(heroDoes(open, { kind: 'strike', targetId: 's1', hand: 'right' }).events),
    ).toBe('TOO_CLOSE');

    const walls: Record<string, BattleHexLook> = Object.fromEntries(
      ['8:8', '8:7', '9:7', '8:9', '9:9'].map((key) => [key, 'wall']),
    );
    const boxed = giveTurn(
      battleWith(
        [bowHero, enemyCreature('skeleton-warrior', 's1', { columnIndex: 10, rowIndex: 8 })],
        hexagonBoard(3, walls),
      ),
      ['hero', 's1'],
    );
    const shot = heroDoes(boxed, { kind: 'strike', targetId: 's1', hand: 'right' });
    expect(rejectionOf(shot.events)).toBeNull();
    expect(eventTypes(shot.events)).toContain('STRIKE_DEALT');
  });

  it('refuses a shot beyond three hexes', () => {
    const bowHero = hero(
      { columnIndex: 9, rowIndex: 8 },
      { hands: { right: handsOf(archer()).right, left: null } },
    );
    const far = giveTurn(
      battleWith(
        [bowHero, enemyCreature('skeleton-warrior', 's1', { columnIndex: 13, rowIndex: 8 })],
        hexagonBoard(4),
      ),
      ['hero', 's1'],
    );
    expect(
      rejectionOf(heroDoes(far, { kind: 'strike', targetId: 's1', hand: 'right' }).events),
    ).toBe('OUT_OF_RANGE');
  });
});

describe('skeleton warrior (R-AI-2)', () => {
  it('picks the hero from where it stands, then walks up only after the block window', () => {
    const struck = enemyTurn(
      enemyFirst([
        hero({ columnIndex: 9, rowIndex: 8 }),
        enemyCreature('skeleton-warrior', 's1', { columnIndex: 12, rowIndex: 8 }),
      ]),
    );
    expect(eventTypes(struck.events)).toEqual(['STRIKE_DEALT', 'REACTION_OPENED']);
    expect(positionOf(struck.battle, participantsOf(struck.battle)[1])).toEqual({
      columnIndex: 12,
      rowIndex: 8,
    });

    const hit = heroDoes(struck.battle, { kind: 'take-hit' });
    const rest = enemyTurn(hit.battle);
    const types = [struck.events, hit.events, rest.events].flatMap(eventTypes);
    expect(types.filter((t) => t === 'STRIKE_DEALT')).toHaveLength(1);
    expect(types.indexOf('CREATURE_MOVED')).toBeGreaterThan(types.indexOf('REACTION_OPENED'));
    const warrior = participantsOf(rest.battle).find((c) => c.id === 's1')!;
    expect(battleDistance(positionOf(rest.battle, warrior), { columnIndex: 9, rowIndex: 8 })).toBe(
      1,
    );
  });

  it('guesses where to raise its shield, and the hero hits at once without waiting to aim', () => {
    const battle = enemyFirst([
      hero({ columnIndex: 9, rowIndex: 8 }),
      enemyCreature('skeleton-warrior', 's1', { columnIndex: 10, rowIndex: 8 }),
    ]);
    const mine = giveTurn(battle, ['hero', 's1']);
    const { battle: after, events } = heroDoes(mine, {
      kind: 'strike',
      targetId: 's1',
      hand: 'right',
    });
    expect(eventTypes(events).slice(0, 3)).toEqual([
      'STRIKE_DEALT',
      'REACTION_OPENED',
      'SHIELD_PLACED',
    ]);
    expect(eventTypes(events)).not.toContain('REACTION_AIMING');
    expect(after.reaction).toBeUndefined();
    expect(after.pending).toEqual([]);
    expect(after.activeId).toBe('hero');
    const shield = (events[2].payload as { hex: IHexCoordinates }).hex;
    const outcome = events.find((e) => e.type === 'STRIKES_RESOLVED')!.payload as {
      results: Array<{ outcome: string }>;
    };
    expect(outcome.results[0].outcome).toBe(sameHex(shield, BATTLE_CENTRE) ? 'blocked' : 'hit');
  });

  it('does not always cover the hex the hero stands on', () => {
    const covered = new Set<string>();
    for (let seq = 0; seq < 12; seq++) {
      const start = giveTurn(
        enemyFirst([
          hero({ columnIndex: 9, rowIndex: 8 }),
          enemyCreature('skeleton-warrior', 's1', { columnIndex: 10, rowIndex: 8 }),
        ]),
        ['hero', 's1'],
      );
      start.strikeSeq = seq * 3;
      const { events } = heroDoes(start, { kind: 'strike', targetId: 's1', hand: 'right' });
      const placed = events.find((e) => e.type === 'SHIELD_PLACED')!.payload as {
        hex: IHexCoordinates;
      };
      covered.add(coordinateKey(placed.hex));
    }
    expect(covered.size).toBeGreaterThan(2);
  });
});

describe('enemies keep out of the hero sweep', () => {
  it('holds back instead of becoming the third enemy around one hero', () => {
    const battle = giveTurn(
      battleWith(
        [
          hero({ columnIndex: 9, rowIndex: 8 }),
          enemyCreature('skeleton-warrior', 's1', { columnIndex: 10, rowIndex: 8 }),
          enemyCreature('skeleton-warrior', 's2', { columnIndex: 9, rowIndex: 9 }),
          enemyCreature('skeleton-warrior', 's3', { columnIndex: 6, rowIndex: 8 }),
        ],
        hexagonBoard(4),
      ),
      ['s3', 'hero', 's1', 's2'],
    );
    expect(decide(battle)).toEqual({ kind: 'end-turn' });
  });

  it('crowds in as the third when that boxes the hero against the wall', () => {
    const walls: Record<string, 'wall'> = {};
    for (const hex of ['8:8', '8:9', '8:7']) walls[hex] = 'wall';
    const battle = giveTurn(
      battleWith(
        [
          hero({ columnIndex: 9, rowIndex: 8 }),
          enemyCreature('skeleton-warrior', 's1', { columnIndex: 10, rowIndex: 8 }),
          enemyCreature('skeleton-warrior', 's2', { columnIndex: 9, rowIndex: 9 }),
          enemyCreature('skeleton-warrior', 's3', { columnIndex: 11, rowIndex: 7 }),
        ],
        hexagonBoard(4, walls),
      ),
      ['s3', 'hero', 's1', 's2'],
    );
    expect(decide(battle)).toMatchObject({ kind: 'strike', targetId: 'hero' });
  });

  it('still joins the fight as the second enemy', () => {
    const battle = giveTurn(
      battleWith(
        [
          hero({ columnIndex: 9, rowIndex: 8 }),
          enemyCreature('skeleton-warrior', 's1', { columnIndex: 10, rowIndex: 8 }),
          enemyCreature('skeleton-warrior', 's2', { columnIndex: 7, rowIndex: 8 }),
        ],
        hexagonBoard(4),
      ),
      ['s2', 'hero', 's1'],
    );
    expect(decide(battle)).toMatchObject({ kind: 'strike', targetId: 'hero' });
  });
});

describe('skeleton king (R-AI-3)', () => {
  it('pushes an adjacent hero onto a saw behind the hero instead of striking', () => {
    const battle = enemyFirst(
      [
        hero({ columnIndex: 10, rowIndex: 8 }),
        enemyCreature('skeleton-king', 'k', { columnIndex: 9, rowIndex: 8 }),
      ],
      { '11:8': 'saw' },
    );
    const { battle: after, events } = enemyTurn(battle);
    expect(eventTypes(events)).toEqual([
      'DISPLACE_STARTED',
      'DISPLACED',
      'HAZARD_TRIGGERED',
      'TASK_ISSUED',
    ]);
    expect(after.task).toMatchObject({ kind: 'saw', creatureId: 'hero' });
    expect(after.activeId).toBe('k');
  });

  it('strikes when there is no saw behind the hero', () => {
    const { events } = enemyTurn(
      enemyFirst([
        hero({ columnIndex: 10, rowIndex: 8 }),
        enemyCreature('skeleton-king', 'k', { columnIndex: 9, rowIndex: 8 }),
      ]),
    );
    expect(eventTypes(events)).toContain('STRIKE_DEALT');
    expect(eventTypes(events)).not.toContain('DISPLACE_STARTED');
  });
});

describe('REQ-BTL-013 enemy AI reads only the projection', () => {
  it.each(['skeleton-warrior', 'skeleton-king', 'skeleton-archer'])(
    '%s decides the same whatever the hidden side is',
    (kind) => {
      const start = giveTurn(
        battleWith([
          hero({ columnIndex: 9, rowIndex: 8 }),
          enemyCreature(kind, 'e', { columnIndex: 10, rowIndex: 8 }),
        ]),
        ['hero', 'e'],
      );
      moveParticipant(start, participantsOf(start)[1], { columnIndex: 11, rowIndex: 8 });
      const battle = strikeOpenedFar(start);
      const twin = reloadedBattle(battle);
      twin.pending[0].fromHex = { columnIndex: 12, rowIndex: 8 };
      expect(decide(battle)).toEqual(decide(twin));
    },
  );
});

function strikeOpenedFar(start: BattleState): BattleState {
  const next = reloadedBattle(start);
  moveParticipant(next, participantsOf(next)[1], { columnIndex: 10, rowIndex: 8 });
  return strikeOpened(next, 'hero', 'e');
}
