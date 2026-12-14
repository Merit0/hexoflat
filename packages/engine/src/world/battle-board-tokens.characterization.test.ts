import { describe, expect, it } from 'vitest';
import { CONTENT } from '../content/content-map';
import { contentKey } from '../content/content-keys';
import { BATTLE_CREATURES, battleTokenKeyOfKind, enemyCreature } from '../battle/battle-catalogue';
import { battleWith } from '../battle/battle-entry-test-setup';
import { hero } from '../battle/battle-test-setup';
import { boardOfBattle, battleTokenCell, participantById, setHp } from '../battle/participants';
import { BATTLE_CENTRE } from '../battle/hex-battle-geom';
import { tokenOn } from './token-commands';

const KINDS = ['skeleton-warrior', 'skeleton-king', 'skeleton-archer'] as const;

function battleOfKinds() {
  return battleWith([
    hero(BATTLE_CENTRE, { id: 'hero-a' }),
    ...KINDS.map((kind, index) =>
      enemyCreature(kind, `enemy-${index}`, { columnIndex: 7 + index, rowIndex: 6 }),
    ),
  ]);
}

function tokenOf(battle: ReturnType<typeof battleOfKinds>, id: string) {
  const map = boardOfBattle(battle);
  const spot = battleTokenCell(map, id)!;
  return tokenOn(map, spot.tile, spot.layer)!;
}

describe('REQ-BT-20 battle board tokens take their type from the creature kind', () => {
  it.each(KINDS.map((kind, index) => [kind, index] as const))(
    'REQ-BT-20 a killed %s lies as remains with the grave sprite',
    (_kind, index) => {
      const battle = battleOfKinds();
      setHp(participantById(battle, `enemy-${index}`)!, 0);
      expect(tokenOf(battle, `enemy-${index}`).spritePath).toBe(
        '/hex-assets/hex-constructs/battle/grave-hex.png',
      );
    },
  );

  it.each(KINDS.map((kind, index) => [kind, index] as const))(
    'REQ-BT-20 a living %s stands as the token type of its kind',
    (kind, index) => {
      expect(tokenOf(battleOfKinds(), `enemy-${index}`).hexobjectKey).toBe(kind);
    },
  );

  it.each(Object.values(BATTLE_CREATURES).map((def) => [def.id, def.token] as const))(
    'REQ-BT-20 kind %s names the content token type %s with a sprite',
    (kind, token) => {
      expect(battleTokenKeyOfKind(kind)).toBe(token);
      expect(CONTENT[contentKey(token)].spritePath).toEqual(expect.any(String));
    },
  );

  it.each(KINDS)('REQ-BT-20 the %s token type holds its remains sprite', (kind) => {
    expect(CONTENT[battleTokenKeyOfKind(kind)].remainsSpritePath).toEqual(expect.any(String));
  });

  it('REQ-BT-20 an unknown kind has no token type', () => {
    expect(() => battleTokenKeyOfKind('nobody')).toThrow('Unknown battle creature kind: nobody');
  });

  it('REQ-BT-20 the hero token is the hero type', () => {
    expect(tokenOf(battleOfKinds(), 'hero-a').hexobjectKey).toBe('hero');
  });
});
