import { test } from '@fixtures';
import { EquipmentSmartStepFeature } from '@features/world/equipment-smart-step.feature';

test.describe('equipment Smart Step', { tag: ['@hero'] }, () => {
  test.describe.configure({ timeout: 120_000 });
  test('EA-11: every fifth world step is free; reload and camp retain the counter', async () => {
    const step = new EquipmentSmartStepFeature();
    await step.start();
    await step.equip();
    await step.walk(5);
    await step.verify(46, 5);
    await step.reload();
    await step.verify(46, 5);
    await step.visitCamp(46);
    await step.walk(2);
    await step.verify(46, 5);
  });
});
