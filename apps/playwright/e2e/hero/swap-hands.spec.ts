import { test } from '@fixtures';
import { SwapHandsFeature } from '@features/world/swap-hands.feature';
import { EquipSlot } from '@config/equip-slot';
import { HexobjectKeys } from '@config/test-data';

const { sword, shield } = HexobjectKeys;
const hand = 'hand';

test.describe('hands', { tag: ['@hero'] }, () => {
  test('Verify the sword and the shield swap hands by dragging and stay swapped after a reload', async () => {
    const hands = new SwapHandsFeature();
    await hands.openCampHolding({ weapon: sword, shield });

    await hands.dragToHand(sword, EquipSlot.SHIELD);
    await hands.verifyHands(shield, sword);
    await hands.reloadInventory();
    await hands.verifyHands(shield, sword);

    await hands.dragToHand(sword, EquipSlot.WEAPON);
    await hands.verifyHands(sword, shield);
  });

  test('Verify the sword and the shield move into the empty other hand', async () => {
    const hands = new SwapHandsFeature();
    await hands.openCampHolding({ weapon: sword });
    await hands.dragToHand(sword, EquipSlot.SHIELD);
    await hands.verifyHands(hand, sword);
    await hands.dragToHand(sword, EquipSlot.WEAPON);
    await hands.verifyHands(sword, hand);
  });

  test('Verify the shield moves into the empty right hand and stays there after a reload', async () => {
    const hands = new SwapHandsFeature();
    await hands.openCampHolding({ shield });
    await hands.dragToHand(shield, EquipSlot.WEAPON);
    await hands.verifyHands(shield, hand);
    await hands.reloadInventory();
    await hands.verifyHands(shield, hand);
  });
});
