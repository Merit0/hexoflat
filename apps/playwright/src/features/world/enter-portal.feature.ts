import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import type { TestHexCoordinates } from '@framework/test-api';

const ENTER_LABEL = /^\s*(Входити|Enter)\s*$/;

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

  async findCaveExit(): Promise<TestHexCoordinates> {
    return this.step('Find the one exit of the cave', () =>
      this.campingMap.hexBoard.requireSingleTileWithKey('cave-exit'),
    );
  }

  async verifyStandsBeside(cell: TestHexCoordinates): Promise<void> {
    await this.step('Verify the hero stands beside the hex', () =>
      this.campingMap.hexBoard.verifyHeroBesideTile(cell),
    );
  }
}
