import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import { tokenCoordinates, type MapToken } from '@config/test-data';

const ENTER_LABEL = /^\s*(Входити|Enter)\s*$/;
const DUNGEON_CLOSED_TEXT = /Підземелля поки що закрите|The dungeon is closed for now/;

export class EnterPortalFeature extends BaseFeature {
  private readonly campingMap = new CampingMapPage();

  async enterWithTool(): Promise<void> {
    await this.step('Click ENTER on the tool hex and wait for the new board', async () => {
      await this.campingMap.toolActionOverlay.verifyOfferedAction(ENTER_LABEL);
      await this.campingMap.toolActionOverlay.triggerAction();
      await this.campingMap.toolActionOverlay.verifyToolHexHidden();
      await this.campingMap.hexBoard.waitForStepToFinish();
      await this.campingMap.hexBoard.waitForReady();
    });
  }

  async findDungeonClosed(entrance: MapToken): Promise<void> {
    await this.step(
      `Click ENTER on "${entrance}" and read that the dungeon is closed`,
      async () => {
        await this.campingMap.toolActionOverlay.verifyOfferedAction(ENTER_LABEL);
        await this.campingMap.toolActionOverlay.triggerAction();
        await this.campingMap.actionAlertBanner.verifyIsVisibleMatching(DUNGEON_CLOSED_TEXT);
        await this.campingMap.hexBoard.waitForStepToFinish();
        await this.campingMap.toolRing.verifyStandsOn(tokenCoordinates(entrance));
      },
    );
  }
}
