import { describe, expect, it } from 'vitest';
import { playerActor } from '../actors/actor-command';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { placeToken } from '../world/token-commands';
import { actInBattle } from './apply-battle';
import { creatureById, isFreeHex } from './battle-board';
import { BATTLE_RULES } from './battle-content';
import { battleTokenId } from './battle-field';
import { battleWith, giveTurn, hero, hexagonBoard, skeleton } from './battle-test-setup';
import { cheapestPaths } from './movement';
import { battleCellAt, boardOfBattle, positionOf } from './participants';
import { projectBattleForViewer } from './projection';

const start = { columnIndex: 9, rowIndex: 8 };
const destination = { columnIndex: 10, rowIndex: 8 };
const enemy = { columnIndex: 8, rowIndex: 8 };
const move = {
  actor: playerActor('hero'),
  action: { kind: 'move', hex: destination },
  atMs: 0,
} as const;

describe('REQ-BT-19 battle standing rules', () => {
  it('still blocks a wall or boulder and allows a step onto a saw', () => {
    const creatures = [hero(start), skeleton('s1', enemy)];
    const wall = battleWith(creatures, hexagonBoard(3, { '10:8': 'wall' }));
    const boulder = battleWith(creatures, hexagonBoard(), 't7-stand', [
      { id: 'boulder', pos: destination },
    ]);
    const saw = giveTurn(battleWith(creatures, hexagonBoard(3, { '10:8': 'saw' })), ['hero', 's1']);

    for (const battle of [wall, boulder]) {
      giveTurn(battle, ['hero', 's1']);
      expect(actInBattle(battle, move)).toMatchObject({ rejected: 'HEX_BLOCKED' });
      expect(isFreeHex(projectBattleForViewer(battle, 'heroes'), destination)).toBe(false);
    }
    expect(isFreeHex(projectBattleForViewer(saw, 'heroes'), destination)).toBe(true);
    expect(actInBattle(saw, move)).toContainEqual(
      expect.objectContaining({ type: 'CREATURE_MOVED' }),
    );
  });

  it.each(['TOP', 'COVERED'] as const)(
    'blocks a delve key on %s in commands and views',
    (layer) => {
      const player = hero(start);
      const battle = giveTurn(
        battleWith([player, skeleton('s1', enemy)], hexagonBoard(), 't7-stand'),
        ['hero', 's1'],
      );
      const key = HexObjectFactory.create(battleTokenId('b1', 1), HEXOBJECT_KEYS.DELVE_KEY);
      placeToken('CROUPIER', boardOfBattle(battle), battleCellAt(battle, destination)!, key, layer);
      const will = battle.turnWill;

      expect(actInBattle(battle, move)).toMatchObject({ rejected: 'HEX_BLOCKED' });
      expect(positionOf(battle, player)).toEqual(start);
      expect(battle.turnWill).toBe(will);
      const view = projectBattleForViewer(battle, 'heroes');
      expect(isFreeHex(view, destination)).toBe(false);
      expect(
        cheapestPaths(view, creatureById(view, 'hero')!, BATTLE_RULES).has(
          coordinateKey(destination),
        ),
      ).toBe(false);
    },
  );
});
