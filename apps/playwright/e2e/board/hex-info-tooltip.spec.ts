import { test } from '@fixtures';
import { OpenCampingMapFeature } from '@features/world/open-camping-map.feature';
import { HexInfoTooltipFeature } from '@features/world/hex-info-tooltip.feature';
import { HexobjectKeys } from '@config/test-data';

test.describe('hex hover card', { tag: ['@board'] }, () => {
  test('E2E-HOVER-01 the card of the camp door shows on hover and goes with the pointer', async () => {
    await new OpenCampingMapFeature().open();
    const hexInfo = new HexInfoTooltipFeature();

    await hexInfo.hoverToken('homelandGate');
    await hexInfo.verifyShowsTitle(/\S/);
    await hexInfo.leaveTheBoard();

    await hexInfo.verifyIsHidden();
  });

  test.skip('Hovering an item on the map shows its name @needs-tokens:drawn', async () => {
    await new OpenCampingMapFeature().open();
    const hexInfo = new HexInfoTooltipFeature();

    await hexInfo.placeItemAndHover(HexobjectKeys.axe);

    await hexInfo.verifyShowsTitle(/Axe/i);
  });

  test.skip('The stash chest shows as interactable @needs-tokens:drawn', async () => {
    await new OpenCampingMapFeature().open();
    const hexInfo = new HexInfoTooltipFeature();

    await hexInfo.hoverToken('stashChest');

    await hexInfo.verifySealState('interactable');
  });

  test.skip('A working construction shows as interactable @needs-tokens:drawn', async () => {
    await new OpenCampingMapFeature().open();
    const hexInfo = new HexInfoTooltipFeature();

    await hexInfo.hoverFirstHexWithKey(HexobjectKeys.fireplace);

    await hexInfo.verifySealState('interactable');
  });

  test.skip('An item shows its icon and token type, and the divider gem follows the light @needs-tokens:drawn', async () => {
    await new OpenCampingMapFeature().open();
    const hexInfo = new HexInfoTooltipFeature();

    await hexInfo.placeItemAndHover(HexobjectKeys.sword);

    await hexInfo.verifyShowsItemIconAndTokenType(/Idol/i);
  });

  test.skip('A construction shows a general icon on top and no token type @needs-tokens:drawn', async () => {
    await new OpenCampingMapFeature().open();
    const hexInfo = new HexInfoTooltipFeature();

    await hexInfo.hoverFirstHexWithKey(HexobjectKeys.fireplace);

    await hexInfo.verifyShowsIconWithoutTokenType();
  });

  test.skip('The card disappears when the pointer leaves the board @needs-tokens:drawn', async () => {
    await new OpenCampingMapFeature().open();
    const hexInfo = new HexInfoTooltipFeature();
    await hexInfo.placeItemAndHover(HexobjectKeys.axe);
    await hexInfo.verifyShowsTitle(/Axe/i);

    await hexInfo.leaveTheBoard();

    await hexInfo.verifyIsHidden();
  });
});
