import { expect, test } from '@fixtures';
import { EffortStepFeature } from '@features/world/effort-step.feature';
import { MoveHeroFeature } from '@features/world/move-hero.feature';
import { VerifyHeroPositionFeature } from '@features/world/verify-hero-position.feature';

test.describe('an effort step at zero Will', { tag: ['@board'] }, () => {
  test('E2E-BOARD-05 REQ-DELVE-020 without Will only the right answer moves the hero', async () => {
    const effort = new EffortStepFeature();
    await effort.standInSilesiaWithoutWill();
    const { boardId } = await new MoveHeroFeature().readPlace();
    const from = await effort.readPosition();
    const target = await effort.askForAStep();
    expect(target).not.toEqual(from);
    await effort.verifyStandsAt(from);

    await effort.answerWrong();
    await effort.verifyStandsAt(from);

    await effort.answerCorrectly();
    await effort.verifyStandsAt(target);

    await effort.reload();
    await effort.verifyStandsAt(target);
    await new VerifyHeroPositionFeature().verifyStandsAt({ boardId, cell: target });
  });
});
