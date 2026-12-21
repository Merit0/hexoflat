import { test } from '@fixtures';
import { EquipmentCritFeature } from '@features/world/equipment-crit.feature';
import { EquipSlot } from '@config/equip-slot';

test.describe('weapon critical strikes', { tag: ['@combat'] }, () => {
  test.skip('Verify critical gear in the bag does not affect a plain weapon @needs-tokens:squads', async () => {
    const crit = new EquipmentCritFeature();
    await crit.start(5, false);
    await crit.strikeAndReload(true, 4);
  });
  test.skip('Verify tier-1 +2% uses the default x2 critical damage @needs-tokens:squads', async () => {
    const crit = new EquipmentCritFeature();
    await crit.start(2, true);
    await crit.strikeAndReload(true, 4);
  });
  test.skip('Verify +10% and x3 work through real equipment and survive reload @needs-tokens:squads', async () => {
    const crit = new EquipmentCritFeature();
    await crit.start(3, true);
    await crit.strikeAndReload(true, 6);
  });
  test.skip('Verify a critical sword in the left hand strikes the same as in the right @needs-tokens:squads', async () => {
    const crit = new EquipmentCritFeature();
    await crit.start(3, true, EquipSlot.SHIELD);
    await crit.strikeAndReload(true, 6);
  });
  test.skip('Verify x4 critical damage survives reload @needs-tokens:squads', async () => {
    const crit = new EquipmentCritFeature();
    await crit.start(4, true);
    await crit.strikeAndReload(true, 8);
  });
  test.skip('Verify x5 and replacing the weapon restore the default x2 critical damage @needs-tokens:squads', async () => {
    const crit = new EquipmentCritFeature();
    await crit.start(5, true);
    await crit.strikeAndReload(true, 10);
    await crit.replaceWithPlainWeapon();
    await crit.strikeAndReload(true, 4);
  });
});
