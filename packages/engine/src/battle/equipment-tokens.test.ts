import { itemShieldBase } from './shield-stats';
import { describe, expect, it } from 'vitest';
import { emptyInventoryState, mintItem } from '../inventory/inventory-state';
import { testItemToken } from '../tokens/item-token-test-setup';
import { loadoutFromInventory } from '../squads/inventory-loadout';
import { heroBattleCreature } from '../squads/squad-battle';
import { syncHandsToInventory, handTokensOf } from '../world/battle-hands-sync';
import { battleItem } from './battle-catalogue';
import { battleHeroStats } from './hero-stats';
import { battleWith, giveTurn, heroDoes, skeleton } from './battle-test-setup';
import { participantsOf, handsOf, maxHpOf, bagOf } from './participants';
import { reloadedBattle } from './battle-entry-test-setup';

const EAST_2 = { columnIndex: 11, rowIndex: 8 };
const EAST_3 = { columnIndex: 12, rowIndex: 8 };

function equipped() {
  const inventory = emptyInventoryState('hero');
  const item = mintItem(inventory, 'sword', 1);
  inventory.equip.weapon = { ...item, token: testItemToken('hero', 'equip.weapon', 'sword')! };
  inventory.equip.shield = {
    ...mintItem(inventory, 'shield', 1),
    token: {
      ...testItemToken('hero', 'equip.shield', 'shield')!,
      attributes: [{ key: 'heart', value: 3 }],
    },
  };
  return inventory;
}

describe('EA5 tokens in battle equipment', () => {
  it('carries owned tokens into battle, stats and saved snapshots without aliasing inventory', () => {
    const inventory = equipped();
    const loadout = loadoutFromInventory(inventory, 3, 4.5);
    const creature = heroBattleCreature(loadout);
    const state = battleWith([creature, skeleton('s1', EAST_2)]);
    const restored = reloadedBattle(state);
    const fighter = participantsOf(restored)[0];
    expect(handsOf(fighter).right?.token).toEqual(inventory.equip.weapon?.token);
    expect(handsOf(fighter).left?.token).toEqual(inventory.equip.shield?.token);
    expect(battleHeroStats(fighter).maxHearts).toBe(3);
    expect(maxHpOf(fighter)).toBe(9);
    expect(itemShieldBase(handsOf(fighter).left).sides).toBe(1);
    expect(handsOf(fighter).right?.power).toBe(2);
    loadout.shield!.token!.attributes[0].value = 9;
    expect(inventory.equip.shield?.token?.attributes[0].value).toBe(3);
    expect(handsOf(creature).left?.token?.attributes[0].value).toBe(3);
  });

  it('preserves tokens when swapping hands in either direction and stowing them', () => {
    const inventory = equipped();
    const creature = heroBattleCreature(loadoutFromInventory(inventory, 3));
    const state = giveTurn(battleWith([creature, skeleton('s1', EAST_3)]), ['hero', 's1']);
    const { battle } = heroDoes(state, {
      kind: 'set-hands',
      right: 'wooden-shield',
      left: 'sword',
    });
    expect(handsOf(participantsOf(battle)[0]).right?.token).toEqual(handsOf(creature).left?.token);
    expect(handsOf(participantsOf(battle)[0]).left?.token).toEqual(handsOf(creature).right?.token);
    expect(bagOf(participantsOf(battle)[0])).toEqual([]);
    const synced = syncHandsToInventory(inventory, creature, participantsOf(battle)[0])!;
    expect(synced.equip.weapon?.token).toEqual(inventory.equip.shield?.token);
    expect(synced.equip.shield?.token).toEqual(inventory.equip.weapon?.token);
    expect(synced.revision).toBe(inventory.revision + 1);
  });

  it('replaces a held token with another of the same type and synchronizes inventory', () => {
    const inventory = equipped();
    const incoming = {
      ...mintItem(inventory, 'shield', 1),
      token: {
        ...testItemToken('hero', 'bag.0', 'shield')!,
        attributes: [{ key: 'deft-hands', value: 2 }],
      },
    };
    inventory.bag[0] = incoming;
    const creature = heroBattleCreature(loadoutFromInventory(inventory, 3));
    const state = giveTurn(battleWith([creature, skeleton('s1', EAST_3)]), ['hero', 's1']);
    const action = {
      kind: 'set-hands' as const,
      right: 'sword',
      left: 'wooden-shield',
      tokenIds: { right: handsOf(creature).right!.token!.id, left: incoming.token.id },
    };
    const { battle } = heroDoes(state, action);
    expect(handsOf(participantsOf(battle)[0]).left?.token?.id).toBe(incoming.token.id);
    expect(battle.turnWill).toBe(state.turnWill - 4);
    const synced = syncHandsToInventory(inventory, creature, participantsOf(battle)[0])!;
    expect(synced.equip.shield?.token?.id).toBe(incoming.token.id);
    expect(synced.bag.some((item) => item?.token?.id === inventory.equip.shield?.token?.id)).toBe(
      true,
    );
  });

  it('rejects an unowned requested token without spending Will or replacing equipment', () => {
    const creature = heroBattleCreature(loadoutFromInventory(equipped(), 3));
    const state = giveTurn(battleWith([creature, skeleton('s1', EAST_3)]), ['hero', 's1']);
    const { battle, events } = heroDoes(state, {
      kind: 'set-hands',
      right: 'sword',
      left: 'wooden-shield',
      tokenIds: { right: handsOf(creature).right!.token!.id, left: 'not-owned' },
    });
    expect(events[0].type).toBe('BATTLE_REJECTED');
    expect(battle.turnWill).toBe(state.turnWill);
    expect(handsOf(participantsOf(battle)[0])).toEqual(handsOf(creature));
  });

  it('selects the same token in inventory even when two swords have the same battle key', () => {
    const inventory = equipped();
    inventory.equip.weapon = null;
    const first = {
      ...mintItem(inventory, 'sword', 1),
      token: testItemToken('hero', 'bag.0', 'sword')!,
    };
    const second = {
      ...mintItem(inventory, 'sword', 1),
      token: testItemToken('hero', 'bag.1', 'sword')!,
    };
    inventory.bag[0] = first;
    inventory.bag[1] = second;
    const before = heroBattleCreature(loadoutFromInventory(inventory, 3));
    const after = {
      ...before,
      hands: { ...handsOf(before), right: { ...battleItem('sword'), token: second.token } },
    };
    const synced = syncHandsToInventory(inventory, before, after)!;
    expect(synced.equip.weapon?.token?.id).toBe(second.token.id);
    expect(synced.bag[0]?.token?.id).toBe(first.token.id);
    expect(synced.bag[1]).toBeNull();
    delete handsOf(after).right!.token;
    expect(handTokensOf(handsOf(after), synced).right!.token).toEqual(second.token);
  });

  it('accepts old tokenless battle snapshots and still resolves legacy gear', () => {
    const creature = heroBattleCreature({
      id: 'hero',
      hearts: 3,
      weapon: { key: 'sword' },
      shield: { key: 'shield' },
      bag: [],
    });
    const state = reloadedBattle(battleWith([creature, skeleton('s1', EAST_2)]));
    expect(participantsOf(state)[0].equipment).toBeUndefined();
    expect(handsOf(participantsOf(state)[0]).right?.token).toBeUndefined();
    expect(handsOf(participantsOf(state)[0]).right?.power).toBe(2);
  });
});
