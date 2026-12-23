import { test } from '@fixtures';
import { WillEconomyFeature } from '@features/world/will-economy.feature';

test.describe('will economy', { tag: ['@camp'] }, () => {
  test.skip('A paid entrance is locked with a warning when Will is short @needs-tokens:tool', async () => {
    await new WillEconomyFeature().verifyPaidEntranceLocksWhenWillIsShort();
  });

  test.skip('Entering the cave spends its Will price and leaving it is free @needs-tokens:drawn', async () => {
    await new WillEconomyFeature().verifyEnteringCavePaysAndLeavingIsFree(2);
  });
});
