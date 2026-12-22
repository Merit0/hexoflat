import { test } from '@fixtures';
import { WillEconomyFeature } from '@features/world/will-economy.feature';

test.describe('will economy', { tag: ['@camp'] }, () => {
  test('A click alone never moves a hero without Will in Silesia', async () => {
    await new WillEconomyFeature().verifyClickAloneMovesNobodyWithoutWill();
  });

  test.skip('A paid entrance is locked with a warning when Will is short @needs-tokens:tool', async () => {
    await new WillEconomyFeature().verifyPaidEntranceLocksWhenWillIsShort();
  });

  test('Walking around the Camp is free', async () => {
    await new WillEconomyFeature().verifyCampStepsAreFree();
  });

  test.skip('Entering the cave spends its Will price and leaving it is free @needs-tokens:drawn', async () => {
    await new WillEconomyFeature().verifyEnteringCavePaysAndLeavingIsFree(2);
  });
});
