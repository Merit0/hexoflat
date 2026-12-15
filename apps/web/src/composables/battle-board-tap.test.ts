import { describe, expect, it } from 'vitest';
import { battleBoardMapId, type BattleHexLook } from '@hexoflat/engine/battle/battle-field';
import { battleFieldFromLooks } from '@hexoflat/engine/battle/battle-layout-test-setup';
import { BATTLE_RULES } from '@hexoflat/engine/battle/battle-content';
import { enemyCreature } from '@hexoflat/engine/battle/battle-catalogue';
import type {
  BattleCreatureView as BattleCreature,
  BattleState,
} from '@hexoflat/engine/battle/battle-state';
import { projectBattleForViewer } from '@hexoflat/engine/battle/projection';
import { TEST_TOKEN_SECRET, hexagonBoard } from '@hexoflat/engine/battle/battle-test-setup';
import { beginTurn } from '@hexoflat/engine/battle/turn';
import { devBattleHero } from '@/a-game-scenes/battle-scene/dev-battlefield';
import { battleMovePreview, type BattleUiMode } from './battle-board-tap';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { sameHex } from '@hexoflat/engine/battle/hex-battle-geom';
import { testBattleStart } from '@hexoflat/engine/battle/battle-entry-test-setup';

function board(overrides: Record<string, BattleHexLook> = {}): Record<string, BattleHexLook> {
  return hexagonBoard(3, overrides);
}

function heroTurn(terrain: Record<string, BattleHexLook> = {}, will?: number): BattleState {
  const creatures: BattleCreature[] = [
    { ...devBattleHero('h'), pos: { columnIndex: 9, rowIndex: 8 } },
    enemyCreature('skeleton-warrior', 'w', { columnIndex: 10, rowIndex: 5 }),
  ];
  const battle = testBattleStart({
    id: 'b',
    seed: 's',
    field: battleFieldFromLooks(battleBoardMapId('b'), board(terrain)),
    creatures,
    tokenSecret: TEST_TOKEN_SECRET,
  }).battle;
  battle.order = creatures.map((c) => c.id);
  battle.turnIndex = 0;
  beginTurn(battle, 'h', BATTLE_RULES);
  battle.phase = 'act';
  if (will !== undefined) battle.turnWill = will;
  return battle;
}

function preview(battle: BattleState, hex: IHexCoordinates, mode: BattleUiMode = 'move') {
  return battleMovePreview({
    projection: projectBattleForViewer(battle, 'heroes'),
    localHeroIds: ['h'],
    mode,
    hex,
    rules: BATTLE_RULES,
  });
}

describe('battleMovePreview', () => {
  it('returns the cheapest path and its total Will cost to the hovered hex', () => {
    const result = preview(heroTurn(), { columnIndex: 11, rowIndex: 8 });
    expect(result?.path).toEqual([
      { columnIndex: 10, rowIndex: 8 },
      { columnIndex: 11, rowIndex: 8 },
    ]);
    expect(result?.cost).toBe(2 * BATTLE_RULES.step.floor);
    expect(result?.reachable).toBe(true);
  });

  it('still shows a path the hero cannot afford, marked unreachable', () => {
    const result = preview(heroTurn({}, 1), { columnIndex: 11, rowIndex: 8 });
    expect(result?.path).toHaveLength(2);
    expect(result?.reachable).toBe(false);
  });

  it('ends a path on a saw but never walks through one', () => {
    const result = preview(heroTurn({ '10:8': 'saw' }), { columnIndex: 10, rowIndex: 8 });
    expect(result?.path).toEqual([{ columnIndex: 10, rowIndex: 8 }]);
    const around = preview(heroTurn({ '10:8': 'saw' }), { columnIndex: 11, rowIndex: 8 });
    expect(around?.path.some((h) => sameHex(h, { columnIndex: 10, rowIndex: 8 }))).toBe(false);
  });

  it('shows nothing on the hero hex, outside move mode, or on a foe', () => {
    expect(preview(heroTurn(), { columnIndex: 9, rowIndex: 8 })).toBeNull();
    expect(preview(heroTurn(), { columnIndex: 10, rowIndex: 8 }, 'strike')).toBeNull();
    expect(preview(heroTurn(), { columnIndex: 10, rowIndex: 5 })).toBeNull();
  });
});
