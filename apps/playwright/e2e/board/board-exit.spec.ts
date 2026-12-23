import { test } from '@fixtures';
import { BoardExitFeature } from '@features/world/board-exit.feature';
import { MoveHeroFeature } from '@features/world/move-hero.feature';
import { VerifyHeroPositionFeature } from '@features/world/verify-hero-position.feature';

test.describe('board exit', { tag: ['@board'] }, () => {
  test('E2E-BOARD-03 a hero crosses to the north board and returns', async () => {
    const board = new BoardExitFeature();
    await board.standInSilesia();
    await board.standBesideNorthExit();
    const before = await new MoveHeroFeature().readPlace();

    await board.crossTo('N');
    await board.verifyUrl('silesia-north');
    await board.verifyArrivedOnNorthBoard();

    await board.crossTo('S');
    await board.verifyUrl('silesia');
    await new VerifyHeroPositionFeature().verifyStandsAt(before);
  });

  test('E2E-BOARD-04 a link to another location returns the hero to the north board', async () => {
    const board = new BoardExitFeature();
    const moveHero = new MoveHeroFeature();
    await board.standInSilesia();
    await board.standBesideNorthExit();
    await board.crossTo('N');
    const arrival = await moveHero.readPlace();
    const target = await moveHero.chooseStep();
    await moveHero.stepTo(target);

    await board.openLink('cave');

    await board.verifyUrl('silesia-north');
    await new VerifyHeroPositionFeature().verifyStandsAt({ ...arrival, cell: target });
  });
});
