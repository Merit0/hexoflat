import { reloadedBattle } from '@hexoflat/engine/battle/battle-entry-test-setup';
import { hexagonBoard } from '@hexoflat/engine/battle/battle-test-setup';
import { battleBoardMapId, type BattleHexLook } from '@hexoflat/engine/battle/battle-field';
import { battleFieldFromLooks } from '@hexoflat/engine/battle/battle-layout-test-setup';
import { describe, expect, it } from 'vitest';
import { BATTLE_RULES } from '@hexoflat/engine/battle/battle-content';
import { battleItem, enemyCreature } from '@hexoflat/engine/battle/battle-catalogue';
import type {
  BattleCreatureView as BattleCreature,
  BattleState,
} from '@hexoflat/engine/battle/battle-state';
import { projectBattleForViewer } from '@hexoflat/engine/battle/projection';
import { TEST_TOKEN_SECRET } from '@hexoflat/engine/battle/battle-test-setup';
import { beginTurn } from '@hexoflat/engine/battle/turn';
import { devBattleHero } from '@/a-game-scenes/battle-scene/dev-battlefield';
import { battleOverlayModel, type BattleOverlayInput } from './battle-overlay-model';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { setShields } from '@hexoflat/engine/battle/participants';
import { testBattleStart } from '@hexoflat/engine/battle/battle-entry-test-setup';

function board(overrides: Record<string, BattleHexLook> = {}): Record<string, BattleHexLook> {
  return hexagonBoard(3, overrides);
}

function heroTurn(
  creatures: BattleCreature[],
  terrain: Record<string, BattleHexLook> = {},
): BattleState {
  const battle = testBattleStart({
    id: 'b',
    seed: 's',
    field: battleFieldFromLooks(battleBoardMapId('b'), board(terrain)),
    creatures,
    tokenSecret: TEST_TOKEN_SECRET,
  }).battle;
  battle.order = creatures.map((c) => c.id);
  battle.turnIndex = 0;
  beginTurn(battle, creatures[0].id, BATTLE_RULES);
  return battle;
}

function model(battle: BattleState, patch: Partial<BattleOverlayInput> = {}) {
  return battleOverlayModel({
    projection: projectBattleForViewer(battle, 'heroes'),
    zones: null,
    mode: null,
    results: [],
    ...patch,
  });
}

const hero = () => ({ ...devBattleHero('h'), pos: { columnIndex: 9, rowIndex: 8 } });

describe('battle overlay model', () => {
  it('puts no price or reachable marks on the board in move mode', () => {
    const battle = heroTurn(
      [hero(), enemyCreature('skeleton-warrior', 'w', { columnIndex: 10, rowIndex: 5 })],
      {
        '10:8': 'saw',
      },
    );
    expect(model(battle, { mode: 'move' }).marks).toEqual([]);
  });

  it('marks only the foes a strike or push can reach', () => {
    const battle = heroTurn([
      hero(),
      enemyCreature('skeleton-warrior', 'near', { columnIndex: 10, rowIndex: 8 }),
      enemyCreature('skeleton-warrior', 'two', { columnIndex: 7, rowIndex: 8 }),
      enemyCreature('skeleton-king', 'king', { columnIndex: 9, rowIndex: 9 }),
    ]);
    const targets = (mode: 'strike' | 'push') =>
      model(battle, { mode })
        .marks.filter((m) => m.tone === 'target')
        .map((m) => coordinateKey(m.hex));
    expect(targets('strike').sort()).toEqual(['10:8', '7:8', '9:9']);
    expect(targets('push')).toEqual(['10:8']);
  });

  it('shows the ring of a strike waiting on the hero, and placed shields', () => {
    const battle = heroTurn([
      hero(),
      enemyCreature('skeleton-warrior', 'w', { columnIndex: 11, rowIndex: 8 }),
    ]);
    battle.pending = [
      {
        id: 'p1',
        attackerId: 'w',
        targetId: 'h',
        fromHex: { columnIndex: 10, rowIndex: 8 },
        ring: [
          { columnIndex: 10, rowIndex: 8 },
          { columnIndex: 9, rowIndex: 9 },
        ],
        power: 1,
      },
      {
        id: 'p2',
        attackerId: 'w',
        targetId: 'h',
        fromHex: { columnIndex: 9, rowIndex: 9 },
        ring: [{ columnIndex: 9, rowIndex: 9 }],
        power: 1,
      },
    ];
    setShields(battle, [{ columnIndex: 9, rowIndex: 9 }]);
    const { marks } = model(battle);
    expect(marks.filter((m) => m.tone === 'ring')).toHaveLength(3);
    expect(marks).toContainEqual({ hex: { columnIndex: 9, rowIndex: 9 }, tone: 'shield' });
  });

  it('keeps the strike ring hidden while the enemy is still animating towards it', () => {
    const battle = heroTurn([
      hero(),
      enemyCreature('skeleton-warrior', 'w', { columnIndex: 11, rowIndex: 8 }),
    ]);
    battle.pending = [
      {
        id: 'p1',
        attackerId: 'w',
        targetId: 'h',
        fromHex: { columnIndex: 10, rowIndex: 8 },
        ring: [{ columnIndex: 10, rowIndex: 8 }],
        power: 1,
      },
    ];
    expect(model(battle, { animating: true }).marks.some((m) => m.tone === 'ring')).toBe(false);
    expect(model(battle, { animating: false }).marks.some((m) => m.tone === 'ring')).toBe(true);
  });

  it('draws deployment zones and defend results, and nothing for the enemy turn', () => {
    const battle = heroTurn([
      enemyCreature('skeleton-warrior', 'w', { columnIndex: 11, rowIndex: 8 }),
      hero(),
    ]);
    const { marks } = model(battle, {
      mode: 'move',
      zones: {
        heroes: [{ columnIndex: 6, rowIndex: 8 }],
        enemies: [{ columnIndex: 12, rowIndex: 8 }],
      },
      results: [{ fromHex: { columnIndex: 10, rowIndex: 8 }, outcome: 'blocked' }],
    });
    expect(marks.map((m) => m.tone).sort()).toEqual(['blocked', 'enemyZone', 'heroZone']);
  });

  it('keeps the hidden side of an enemy strike out of the overlay', () => {
    const battle = heroTurn([
      hero(),
      enemyCreature('skeleton-warrior', 'w', { columnIndex: 11, rowIndex: 8 }),
    ]);
    battle.pending = [
      {
        id: 'p',
        attackerId: 'w',
        targetId: 'h',
        fromHex: { columnIndex: 10, rowIndex: 8 },
        ring: [
          { columnIndex: 10, rowIndex: 8 },
          { columnIndex: 9, rowIndex: 9 },
        ],
        power: 1,
      },
    ];
    const twin = reloadedBattle(battle);
    twin.pending[0].fromHex = { columnIndex: 9, rowIndex: 9 };
    expect(model(battle)).toEqual(model(twin));
  });

  it('uses the bow range for an archer hero', () => {
    const archer = { ...hero(), hands: { right: battleItem('bone-bow'), left: null } };
    const battle = heroTurn([
      archer,
      enemyCreature('skeleton-warrior', 'adj', { columnIndex: 10, rowIndex: 8 }),
      enemyCreature('skeleton-warrior', 'far', { columnIndex: 6, rowIndex: 8 }),
    ]);
    const targets = model(battle, { mode: 'strike' }).marks.filter((m) => m.tone === 'target');
    expect(targets.map((m) => m.hex)).toEqual([{ columnIndex: 6, rowIndex: 8 }]);
  });

  it('shows the real shield hexes revealed after a strike as shield marks', () => {
    const battle = heroTurn([
      hero(),
      enemyCreature('skeleton-warrior', 'w', { columnIndex: 11, rowIndex: 8 }),
    ]);
    const marks = model(battle, {
      mode: 'move',
      revealed: [{ columnIndex: 10, rowIndex: 8 }],
    }).marks;
    expect(marks).toContainEqual({ hex: { columnIndex: 10, rowIndex: 8 }, tone: 'shield' });
  });
});
