import { test } from '@fixtures';
import { BoardExitFeature } from '@features/world/board-exit.feature';
import { HeroPersistenceFeature } from '@features/world/hero-persistence.feature';
import { OpenCampingMapFeature } from '@features/world/open-camping-map.feature';
import { MoveHeroFeature } from '@features/world/move-hero.feature';
import { VerifyHeroPositionFeature } from '@features/world/verify-hero-position.feature';
import { VerifyHeroBoardFeature } from '@features/world/verify-hero-board.feature';

test.describe('hero movement', { tag: ['@board'] }, () => {
  test(
    'E2E-BOARD-01 a new hero steps onto the clicked hex of the camp',
    { tag: '@smoke' },
    async () => {
      const moveHero = new MoveHeroFeature();
      await new OpenCampingMapFeature().open();
      const before = await moveHero.readPlace();
      const stepsBefore = await moveHero.readSteps();
      const target = await moveHero.chooseStep();

      await moveHero.stepTo(target);

      await new VerifyHeroPositionFeature().verifyStandsAt({ ...before, cell: target });
      await new VerifyHeroBoardFeature().verifySteps(stepsBefore + 1);
    },
  );

  test('E2E-BOARD-02 a hero returns to the same hex and explored hexes without browser storage', async () => {
    const board = new BoardExitFeature();
    const moveHero = new MoveHeroFeature();
    const verifyPosition = new VerifyHeroPositionFeature();
    await board.standInSilesia();
    await moveHero.explore(3);
    const place = await moveHero.readPlace();
    const explored = await moveHero.readExploredCells();

    await new HeroPersistenceFeature().wipeEverythingTheBrowserKeeps();
    await board.reload();

    await verifyPosition.verifyStandsAt(place);
    await verifyPosition.verifyExploredCells(explored);
  });
});
