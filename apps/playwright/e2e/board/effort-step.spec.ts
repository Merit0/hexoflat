import { expect, test } from '@fixtures';
import { EffortStepFeature } from '@features/world/effort-step.feature';

test.describe('an effort step at zero Will', { tag: ['@board'] }, () => {
  test.beforeEach(async () => {
    await new EffortStepFeature().standInSilesiaWithoutWill();
  });

  test('REQ-DELVE-020 a correct answer moves the hero one hex and the server keeps it', async () => {
    const effort = new EffortStepFeature();
    const from = await effort.readPosition();
    const target = await effort.askForAStep();
    expect(target).not.toEqual(from);
    await effort.verifyStandsAt(from);
    await effort.answerCorrectly();
    await effort.verifyStandsAt(target);
    await effort.reload();
    await effort.verifyStandsAt(target);
  });

  test('REQ-DELVE-020 a wrong answer moves nobody and asks a new example', async () => {
    const effort = new EffortStepFeature();
    const from = await effort.readPosition();
    const target = await effort.askForAStep();
    await effort.answerWrong();
    await effort.verifyStandsAt(from);
    await effort.answerCorrectly();
    await effort.verifyStandsAt(target);
  });
});
