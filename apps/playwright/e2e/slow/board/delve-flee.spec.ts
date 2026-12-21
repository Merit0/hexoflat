import { test } from '@fixtures';
import { DelveFeature } from '@features/world/delve.feature';

test.describe('a flee from a delve battle', { tag: ['@board'] }, () => {
  test.skip('REQ-JR-11 a flee from a battle on a delve level brings the hero to the camp, closes the delve for its cooldown and drops its key @needs-tokens:squads', async () => {
    test.setTimeout(180_000);
    const delve = new DelveFeature();
    await delve.standInSilesia();
    await delve.enter('caveEntrance');
    await delve.skipSecretPath();
    await delve.takeTheGuardedKeyOnLevelTwo();
    const quote = await delve.fleeABattleWithTheScroll();
    await delve.verifyTheFleeClosedTheDelve('caveEntrance', quote);
  });
});
