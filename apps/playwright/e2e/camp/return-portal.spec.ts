import { test } from '@fixtures';
import { VerifyReturnPortalFeature } from '@features/world/verify-return-portal.feature';

test.describe.skip('return portal', { tag: ['@camp', '@needs-tokens:portal'] }, () => {
  test('A Return Scroll opens a portal to the camp and the same pair leads back', async () => {
    await new VerifyReturnPortalFeature().verifyRoundTripThroughThePortals();
  });

  test('A scroll without the Teleport skill refuses: only Angels can fly', async () => {
    await new VerifyReturnPortalFeature().verifyScrollRefusedWithoutTeleportSkill();
  });

  test('Teleport rank 1 lets a scroll open a portal for 10 Will', async () => {
    await new VerifyReturnPortalFeature().verifyTeleportRankOneOpensThePortalForTenWill();
  });
});
