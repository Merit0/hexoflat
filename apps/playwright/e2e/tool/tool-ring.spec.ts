import { test } from '@fixtures';
import { OpenCampingMapFeature } from '@features/world/open-camping-map.feature';
import { ReloadCampingMapFeature } from '@features/world/reload-camping-map.feature';
import { SwitchHeroBoardTabFeature } from '@features/world/switch-hero-board-tab.feature';
import { MoveHeroFeature } from '@features/world/move-hero.feature';
import { ToolRingFeature } from '@features/world/tool-ring.feature';
import { SwapHandsFeature } from '@features/world/swap-hands.feature';
import { VerifyHeroPositionFeature } from '@features/world/verify-hero-position.feature';
import { VerifyInventoryFeature } from '@features/world/verify-inventory.feature';
import { HexobjectKeys } from '@config/test-data';

test.describe('tool ring', { tag: ['@tool'] }, () => {
  test('E2E-TOOL-01 the wheel takes the hand, the pointer moves it, Escape puts it back', async () => {
    const ring = new ToolRingFeature();
    const moveHero = new MoveHeroFeature();
    const verifyPosition = new VerifyHeroPositionFeature();
    await new OpenCampingMapFeature().open();
    const place = await moveHero.readPlace();
    const [one, other] = await ring.chooseTwoSides();

    await ring.takeWithWheel(one);
    await ring.pointAt(other);
    await ring.clickAwayFromHero();
    await ring.verifyStandsOn(other);
    await verifyPosition.verifyStandsAt(place);

    await ring.putBackWithEscape();
    await moveHero.stepTo(one);
  });

  test('E2E-TOOL-02 USE in Inventory puts the hand on the map and "-" puts it back', async () => {
    const ring = new ToolRingFeature();
    const verifyInventory = new VerifyInventoryFeature();
    await new OpenCampingMapFeature().open();
    const [one, other] = await ring.chooseTwoSides();
    await new SwitchHeroBoardTabFeature().switchTo('inventory');

    await ring.useFromInventory('shield');
    await verifyInventory.verifyPanelIsVisible();
    await ring.pointAt(other);
    await ring.putBackWithButton();

    await verifyInventory.verifyPanelIsVisible();
    await new MoveHeroFeature().stepTo(one);
  });

  test('E2E-TOOL-03 after a page reload the hand is back and the hero walks', async () => {
    const ring = new ToolRingFeature();
    await new OpenCampingMapFeature().open();
    const [one, other] = await ring.chooseTwoSides();
    await ring.takeWithWheel(one);

    await new ReloadCampingMapFeature().reload();

    await ring.verifyIsPutBack();
    await new MoveHeroFeature().stepTo(other);
  });

  test('E2E-TOOL-04 USE shows the item of its slot on the map and the wheel switches to the other hand', async () => {
    const ring = new ToolRingFeature();
    await new SwapHandsFeature().openCampHolding({ weapon: HexobjectKeys.sword });
    const [, other] = await ring.chooseTwoSides();

    await ring.useItemFromInventory(HexobjectKeys.sword);
    await ring.switchWithWheelTo('shield', other);
  });
});
