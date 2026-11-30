import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import { OpenCampingMapFeature } from './open-camping-map.feature';
import '@framework/test-api';

const WILL_FOR_THE_WALK = 40;
const EAST_PASSAGE_TOP = { columnIndex: 17, rowIndex: 7 };
const EAST_ARRIVAL = { columnIndex: 1, rowIndex: 7 };
const EAST_BOARD_WEST_PASSAGE_TOP = { columnIndex: 0, rowIndex: 7 };
const CENTRE_RETURN = { columnIndex: 16, rowIndex: 7 };

export class BoardExitFeature extends BaseFeature {
  private readonly map = new CampingMapPage();

  private async enterSilesia(): Promise<void> {
    await new OpenCampingMapFeature().open();
    await this.page.evaluate(
      (current) => window.__HEXOFLAT_TEST__!.prepareKnowledgeWorld(current),
      WILL_FOR_THE_WALK,
    );
    await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
    await this.page.goto('/world/silesia');
    await this.map.hexBoard.waitForReady();
  }

  private async walkOntoExit(side: 'N' | 'S'): Promise<void> {
    const exit = await this.map.hexBoard.requireExitTile(side);
    await this.map.hexBoard.walkTo(exit);
  }

  private async reloadBoard(): Promise<void> {
    await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
    await this.map.reload();
    await this.map.hexBoard.waitForReady();
  }

  async verifyWalkOutAndBack(): Promise<void> {
    await this.step('Walking onto the north exit leads to the neighbour and back', async () => {
      await this.enterSilesia();

      await this.walkOntoExit('N');
      await this.map.verifyUrlMatches(/\/world\/silesia-north/);
      await this.map.hexBoard.waitForReady();
      await this.map.hexBoard.verifyHeroBesideExit('S');

      await this.walkOntoExit('S');
      await this.map.verifyUrlMatches(/\/world\/silesia(?!-)/);
      await this.map.hexBoard.waitForReady();
      await this.map.hexBoard.verifyHeroBesideExit('N');
    });
  }

  async verifyWidePassageKeepsTheRow(): Promise<void> {
    await this.step(
      'The top hex of the three-hex east passage leads across and back along the same row',
      async () => {
        await this.enterSilesia();

        await this.map.hexBoard.walkTo(CENTRE_RETURN);
        await this.map.hexBoard.walkTo(EAST_PASSAGE_TOP);
        await this.map.verifyUrlMatches(/\/world\/silesia-east/);
        await this.map.hexBoard.waitForReady();
        await this.map.hexBoard.verifyHeroSettledAt(EAST_ARRIVAL);

        await this.map.hexBoard.walkTo(EAST_BOARD_WEST_PASSAGE_TOP);
        await this.map.verifyUrlMatches(/\/world\/silesia(?!-)/);
        await this.map.hexBoard.waitForReady();
        await this.map.hexBoard.verifyHeroSettledAt(CENTRE_RETURN);
      },
    );
  }

  async verifyNeighbourPlaceSurvivesReload(): Promise<void> {
    await this.step(
      'A hero on the neighbouring board keeps its board and place on reload',
      async () => {
        await this.enterSilesia();
        await this.walkOntoExit('N');
        await this.map.verifyUrlMatches(/\/world\/silesia-north/);
        await this.map.hexBoard.waitForReady();

        const place = await this.map.hexBoard.moveOneStep();
        await this.reloadBoard();

        await this.map.verifyUrlMatches(/\/world\/silesia-north/);
        await this.map.hexBoard.verifyHeroSettledAt(place);
      },
    );
  }
}
