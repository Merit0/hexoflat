import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';

export class EnterPortalFeature extends BaseFeature {
  private readonly campingMap = new CampingMapPage();

  async enterWithTool(): Promise<void> {
    await this.step('Click ENTER on the tool hex and wait for the new board', async () => {
      await this.campingMap.toolActionOverlay.verifyOfferedAction(/^\s*(Входити|Enter)\s*$/);
      await this.campingMap.toolActionOverlay.triggerAction();
      await this.campingMap.toolActionOverlay.verifyToolHexHidden();
      await this.campingMap.hexBoard.waitForStepToFinish();
      await this.campingMap.hexBoard.waitForReady();
    });
  }
}
