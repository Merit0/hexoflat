import { test } from '@fixtures';
import { VerifyReturnPortalFeature } from '@features/world/verify-return-portal.feature';

test.describe.skip('return portal', { tag: ['@camp', '@needs-tokens:portal'] }, () => {
  test('Leaving the camp by its own gate removes both portals', async () => {
    test.setTimeout(120_000);
    await new VerifyReturnPortalFeature().verifyLeavingByTheGateClosesThePair();
  });

  test('REQ-DELVE-009 a portal opened in the cave leads to the camp and back to the same cave hex', async () => {
    test.setTimeout(120_000);
    await new VerifyReturnPortalFeature().verifyCavePortalPairsWithTheCamp();
  });
});
