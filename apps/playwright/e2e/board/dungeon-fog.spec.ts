import { test } from '@fixtures';
import { DungeonFogFeature } from '@features/world/dungeon-fog.feature';

test.describe('dungeon fog', { tag: ['@board'] }, () => {
  test.skip('Verify the cave exit is a part of the dungeon border, not in the middle @needs-tokens:drawn', async () => {
    await new DungeonFogFeature().openTheCaveAndVerifyTheExitIsOnTheBorder();
  });
});
