import { test } from '@fixtures';
import { MapTokens } from '@config/test-data';
import { SwitchPortalsFeature } from '@features/settings/switch-portals.feature';
import { BoardExitFeature } from '@features/world/board-exit.feature';
import { EnterPortalFeature } from '@features/world/enter-portal.feature';
import { MoveHeroFeature } from '@features/world/move-hero.feature';
import { OpenCampingMapFeature } from '@features/world/open-camping-map.feature';
import { ToolRingFeature } from '@features/world/tool-ring.feature';
import { VerifyHeroPositionFeature } from '@features/world/verify-hero-position.feature';
import { VerifyToolActionFeature } from '@features/world/verify-tool-action.feature';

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

  test('E2E-PORTAL-02 the Settings toggle takes ENTER away and brings it back', async () => {
    const board = new BoardExitFeature();
    const ring = new ToolRingFeature();
    const portals = new SwitchPortalsFeature();
    const toolAction = new VerifyToolActionFeature();
    await new OpenCampingMapFeature().open();
    await new MoveHeroFeature().moveAdjacentTo('homelandGate');
    await ring.takeWithWheel(MapTokens.homelandGate);
    await portals.verifyToolOffersAction();

    await portals.switchTo('OFF');
    await ring.verifyStandsOn(MapTokens.homelandGate);
    await toolAction.verifyActionNoLongerOffered();

    await board.reload();
    await portals.verifyPortals('OFF');
    await ring.takeWithWheel(MapTokens.homelandGate);
    await toolAction.verifyActionNoLongerOffered();

    await portals.switchTo('ON');
    await new EnterPortalFeature().enterWithTool();
    await board.verifyUrl('silesia');
    await new VerifyHeroPositionFeature().verifyStandsAt({ locationKey: 'silesia' });
  });

  test('E2E-PORTAL-03 the hand takes the hero into a small cave and back to Silesia', async () => {
    const board = new BoardExitFeature();
    const enterPortal = new EnterPortalFeature();
    const moveHero = new MoveHeroFeature();
    const ring = new ToolRingFeature();
    const verifyPosition = new VerifyHeroPositionFeature();
    await board.standInSilesia();
    await moveHero.moveAdjacentTo('caveEntrance');
    const silesia = await moveHero.readPlace();

    await ring.takeWithWheel(MapTokens.caveEntrance);
    await enterPortal.enterWithTool();
    await board.verifyUrl('cave');
    await verifyPosition.verifyStandsAt({ locationKey: 'cave' });
    const exit = await enterPortal.findCaveExit();
    await enterPortal.verifyStandsBeside(exit);

    await ring.takeWithWheel(exit);
    await enterPortal.enterWithTool();
    await board.verifyUrl('silesia');
    await verifyPosition.verifyStandsAt({ locationKey: 'silesia', boardId: silesia.boardId });
    await enterPortal.verifyStandsBeside(MapTokens.caveEntrance);
  });
});
