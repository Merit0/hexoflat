import { test } from '@fixtures';
import { BattleCollectFeature } from '@features/world/battle-collect.feature';
import { OpenCampingMapFeature } from '@features/world/open-camping-map.feature';
import { RenderHealthFeature } from '@features/world/render-health.feature';
import { HexobjectKeys } from '@config/test-data';

test.describe('battle collection phase', { tag: ['@combat'] }, () => {
  for (const via of ['wheel', 'inventory'] as const) {
    test.skip(`Verify Hero tool hex can be activated after killing all enemies using ${via === 'wheel' ? 'mouse scroll' : 'inventory USE action'} @needs-tokens:squads`, async () => {
      const collect = new BattleCollectFeature();
      await collect.winTheBattle();
      await collect.verifyToolActivationAfterVictory(via);
    });
  }

  test.skip('Verify a won battle leaves graves, the hand looks through them and picks the loot up, then the hero leaves @needs-tokens:squads', async () => {
    const collect = new BattleCollectFeature();

    await collect.winTheBattle();
    await collect.verifyTheBoardStaysOpenWithGraves();
    await collect.lookThroughEveryGrave();
    await collect.pickUpEverythingLyingAround();
    await collect.verifyTheBagHoldsTheLoot();
    await collect.verifyEveryGraveIsExaminedAndNothingLiesAround();
    await collect.leaveTheBattle();
    await collect.verifyTheBoardIsBack();
  });

  test.skip('Verify a reload in the middle of the collection phase resumes it with the same graves @needs-tokens:squads', async () => {
    const collect = new BattleCollectFeature();

    await collect.winTheBattle();
    await collect.lookThroughEveryGrave();
    await collect.reloadAndVerifyTheCollectionPhaseIsBack();
  });

  test.skip('Verify leaving with loot still lying around asks once and cancel keeps the board @needs-tokens:squads', async () => {
    const collect = new BattleCollectFeature();

    await collect.winTheBattle();
    await collect.lookThroughEveryGraveButOne();
    await collect.verifyLeavingAsksOnceWhileLootRemains();
  });

  test.skip('Verify leaving the battle while a grave loot still flies leaves a clean world board @needs-tokens:squads', async () => {
    await new OpenCampingMapFeature().open();
    const render = new RenderHealthFeature();
    await render.recordTheIdleWorldBoard();
    const collect = new BattleCollectFeature();

    await collect.winTheBattle(HexobjectKeys.boneCourt);
    await collect.lookThroughGravesAndLeaveWhileTheLootFlies();
    await render.verifyTheWorldBoardIsClean();
  });
});
