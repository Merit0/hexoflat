import { test } from '@fixtures';
import { MapTokens } from '@config/test-data';
import { BoardExitFeature } from '@features/world/board-exit.feature';
import { EnterPortalFeature } from '@features/world/enter-portal.feature';
import { MoveHeroFeature } from '@features/world/move-hero.feature';
import { OpenCampingMapFeature } from '@features/world/open-camping-map.feature';
import { ToolRingFeature } from '@features/world/tool-ring.feature';
import { VerifyHeroPositionFeature } from '@features/world/verify-hero-position.feature';

test.describe('portal', { tag: ['@portal'] }, () => {
  test('E2E-PORTAL-01 the hand takes the hero from the camp to Silesia and back', async () => {
    const board = new BoardExitFeature();
    const enterPortal = new EnterPortalFeature();
    const moveHero = new MoveHeroFeature();
    const ring = new ToolRingFeature();
    const verifyPosition = new VerifyHeroPositionFeature();
    await new OpenCampingMapFeature().open();
    const camp = await moveHero.readPlace();
    await moveHero.moveAdjacentTo('homelandGate');

    await ring.takeWithWheel(MapTokens.homelandGate);
    await enterPortal.enterWithTool();
    await board.verifyUrl('silesia');
    await verifyPosition.verifyStandsAt({ locationKey: 'silesia' });
    const silesia = await moveHero.readPlace();

    await board.reload();
    await board.verifyUrl('silesia');
    await verifyPosition.verifyStandsAt(silesia);

    await ring.takeWithWheel(MapTokens.campingEntrance);
    await enterPortal.enterWithTool();
    await board.verifyUrl('camping');
    await verifyPosition.verifyStandsAt({ locationKey: 'camping', boardId: camp.boardId });
  });
});
