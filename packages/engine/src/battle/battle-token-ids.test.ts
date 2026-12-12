import { describe, expect, it } from 'vitest';
import { battleBoardMapId, battleTokenId } from './battle-field';
import { battlefieldSeed, generateBattlefield } from './battlefield';
import { deployBattle } from './battlefield-setup';
import { hero } from './battle-test-setup';
import { warrior, won } from './collect-test-setup';
import { BATTLE_CENTRE } from './hex-battle-geom';

function battleIds(battleId: string): string[] {
  const field = generateBattlefield(
    'crypt',
    battlefieldSeed(battleId, 0),
    battleBoardMapId(battleId),
  );
  const { setup } = deployBattle({
    battleId,
    field,
    heroes: [hero(BATTLE_CENTRE, { id: 'hero' })],
    members: ['skeleton-warrior', 'skeleton-archer', 'skeleton-king'],
    direction: { x: -1, y: 0 },
    ambush: false,
  });
  return [
    ...setup.field.tokens.map(({ id }) => id),
    ...setup.creatures.filter(({ side }) => side === 'enemies').map(({ id }) => id),
  ];
}

describe('REQ-ID-01 battle boards scope every token id', () => {
  it('REQ-ID-01 two battles share no field or participant id, and the hero keeps its id', () => {
    const first = battleIds('4:4:skeleton-pack#0');
    const second = battleIds('4:4:skeleton-pack#1');
    expect(first.every((id) => id.startsWith('battle:4:4:skeleton-pack#0:'))).toBe(true);
    expect(second.every((id) => id.startsWith('battle:4:4:skeleton-pack#1:'))).toBe(true);
    expect(first.filter((id) => second.includes(id))).toEqual([]);
    expect(new Set(first).size).toBe(first.length);
    expect(first.slice(-3)).toEqual([1, 2, 3].map((n) => battleTokenId('4:4:skeleton-pack#0', n)));
  });

  it('REQ-ID-01 remains keep the battle-scoped ids of the defeated enemies', () => {
    const battle = won([
      warrior(battleTokenId('b1', 1), { columnIndex: 10, rowIndex: 8 }),
      warrior(battleTokenId('b1', 2), { columnIndex: 8, rowIndex: 8 }),
    ]);
    expect(battle.collect!.graves.map(({ id }) => id)).toEqual([
      battleTokenId('b1', 1),
      battleTokenId('b1', 2),
    ]);
  });
});
