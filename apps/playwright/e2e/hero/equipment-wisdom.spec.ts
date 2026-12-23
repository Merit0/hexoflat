import { test } from '@fixtures';
import { EquipmentWisdomFeature } from '@features/world/equipment-wisdom.feature';

test.describe.skip('equipment Wisdom @needs-tokens:tool', { tag: ['@hero'] }, () => {
  test.describe.configure({ timeout: 120_000 });

  test('Wisdom tokens display Wisdom and retain their reward after reload', async () => {
    const wisdom = new EquipmentWisdomFeature();
    await wisdom.start(4, false);
    await wisdom.verifyWisdomName();
    await wisdom.openHall();
    await wisdom.equipFromHall();
    await wisdom.reload();
    await wisdom.openHall();
    await wisdom.answerHall(5, 6);
  });

  test('Hall: bag has no effect; equipped Wisdom adds Will, mistakes do not, capacity clamps', async () => {
    const wisdom = new EquipmentWisdomFeature();
    await wisdom.start(4, false);
    await wisdom.openHall();
    await wisdom.answerHallWrong();
    await wisdom.verifyWill(10);
    await wisdom.answerHall(1, 2);
    await wisdom.equipFromHall();
    await wisdom.openHall();
    await wisdom.answerHall(5, 6);
    await wisdom.setWill(49);
    await wisdom.answerHall(1);
    await wisdom.reload();
    await wisdom.verifyWill(50);
  });
});
