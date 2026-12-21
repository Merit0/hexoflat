import { expect, test } from '@fixtures';
import { DelveFeature } from '@features/world/delve.feature';

test.describe('delves behind the cave entrances', { tag: ['@board'] }, () => {
  test.beforeEach(async () => {
    test.setTimeout(120_000);
    await new DelveFeature().standInSilesia();
  });

  test.skip('an entrance card shows the recommended Will, and a hero with less Will enters without a question @needs-tokens:drawn', async () => {
    const delve = new DelveFeature();
    await delve.verifyEntranceCard('caveEntrance', {
      recommended: /^(Recommended: 110 Will|Рекомендовано: 110 Волі)$/,
      state: /Free to enter|Вільно/,
    });
    await delve.enter('caveEntrance');
    await delve.verifyEntranceState('caveEntrance', 'OPEN');
  });

  test.skip('REQ-DELVE-004 leaving frees the entrance and the next entry opens a new cave @needs-tokens:drawn', async () => {
    const delve = new DelveFeature();
    const first = await delve.enter('caveEntrance');
    await delve.verifyEntranceState('caveEntrance', 'OPEN');
    await delve.leaveThroughTheEntrance('caveEntrance');
    await delve.verifyEntranceState('caveEntrance', 'FREE');
    const second = await delve.enter('caveEntrance');
    expect(second.mapId).not.toBe(first.mapId);
  });

  test.skip('REQ-DELVE-003 two entrances hold two independent delves @needs-tokens:drawn', async () => {
    const delve = new DelveFeature();
    const north = await delve.enter('caveEntrance');
    await delve.visitEntranceSurfaceLeavingTheDelveOpen('caveEntranceWest');
    const west = await delve.enter('caveEntranceWest');
    expect(west.mapId).not.toBe(north.mapId);
    await delve.verifyEntranceState('caveEntrance', 'OPEN');
    await delve.verifyEntranceState('caveEntranceWest', 'OPEN');
    await delve.leaveThroughTheEntrance('caveEntranceWest');
    await delve.verifyEntranceState('caveEntranceWest', 'FREE');
    await delve.verifyEntranceState('caveEntrance', 'OPEN');
    await delve.visitEntranceSurfaceLeavingTheDelveOpen('caveEntrance');
    expect((await delve.enter('caveEntrance')).mapId).toBe(north.mapId);
  });

  test.skip('REQ-DELVE-012 the secret path reveals descent on level 1; REQ-DELVE-008 reload keeps level 2; REQ-DELVE-021 retreat is free @needs-tokens:drawn', async () => {
    const delve = new DelveFeature();
    await delve.enter('caveEntrance');
    await delve.verifyLevel(1);
    await delve.solveSecretPath();
    const entry = await delve.descend();
    const visit = await delve.moveBeforeReload();
    await delve.reload();
    await delve.verifyLevel(2);
    await delve.verifyStandsIn(visit);
    await delve.verifyEntranceState('caveEntrance', 'OPEN');
    await delve.ascend();
    await delve.verifyStandsIn(entry);
    await delve.leaveThroughTheEntrance('caveEntrance', true);
    await delve.verifyEntranceState('caveEntrance', 'FREE');
  });

  test.skip('REQ-DELVE-012 a lost secret path reveals an optional enemy and closes on departure @needs-tokens:drawn', async () => {
    test.setTimeout(180_000);
    const delve = new DelveFeature();
    await delve.enter('caveEntrance');
    await delve.failSecretPath();
    await delve.leaveThroughTheEntrance('caveEntrance', true);
    await delve.verifyEntranceState('caveEntrance', 'CLOSED');
  });

  for (const levelTwo of ['boss', 'cave'] as const) {
    test.skip(`REQ-DELVE-015 the boss reveals a portal back to the entrance and closes the delve (level 2: ${levelTwo}) @needs-tokens:squads`, async () => {
      test.setTimeout(180_000);
      const delve = new DelveFeature();
      await delve.enter('caveEntrance');
      await delve.skipSecretPath();
      await delve.reachBossLevel(levelTwo);
      await delve.defeatBoss();
      await delve.leaveThroughBossPortal('caveEntrance');
    });
  }
});
