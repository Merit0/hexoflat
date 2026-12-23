import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import { OpenCampingMapFeature } from './open-camping-map.feature';
import '@framework/test-api';

const WILL_FOR_THE_WALK = 40;
const NORTH_EXIT_APPROACH = { columnIndex: 8, rowIndex: 1 };
const NORTH_ARRIVAL = { columnIndex: 8, rowIndex: 15 };
const EAST_PASSAGE_TOP = { columnIndex: 17, rowIndex: 7 };
const EAST_ARRIVAL = { columnIndex: 1, rowIndex: 7 };
const EAST_BOARD_WEST_PASSAGE_TOP = { columnIndex: 0, rowIndex: 7 };
const CENTRE_RETURN = { columnIndex: 16, rowIndex: 7 };

export class BoardExitFeature extends BaseFeature {
  private readonly map = new CampingMapPage();

  async standInSilesia(): Promise<void> {
    await this.step('Stand in Silesia with Will', async () => {
      await new OpenCampingMapFeature().open();
      await this.page.evaluate(
        (current) => window.__HEXOFLAT_TEST__!.prepareKnowledgeWorld(current),
        WILL_FOR_THE_WALK,
      );
      await this.openLink('silesia');
    });
  }

  async standBesideNorthExit(): Promise<void> {
    await this.step('Walk to the hex beside the north exit', async () => {
      await this.map.hexBoard.walkTo(NORTH_EXIT_APPROACH);
      await this.map.hexBoard.verifyHeroSettledAt(NORTH_EXIT_APPROACH);
    });
  }

  async crossTo(side: 'N' | 'S'): Promise<void> {
    await this.step(`Step onto the ${side} exit`, async () => {
      await this.map.hexBoard.clickTile(await this.map.hexBoard.requireExitTile(side));
      await this.map.hexBoard.waitForStepToFinish();
      await this.map.hexBoard.waitForReady();
    });
  }

  async openLink(locationKey: string): Promise<void> {
    await this.step(`Open the link /world/${locationKey}`, async () => {
      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
      await this.page.goto(`/world/${locationKey}`);
      await this.map.hexBoard.waitForReady();
    });
  }

  async reload(): Promise<void> {
    await this.step('Reload the page', async () => {
      await this.map.reload();
      await this.map.hexBoard.waitForReady();
    });
  }

  async verifyUrl(locationKey: string): Promise<void> {
    await this.step(`Verify the URL is /world/${locationKey}`, () =>
      this.map.verifyUrlMatches(new RegExp(`/world/${locationKey}$`)),
    );
  }

  async verifyArrivedOnNorthBoard(): Promise<void> {
    await this.step('Verify the hero stands behind the south exit of the north board', () =>
      this.map.hexBoard.verifyHeroPlace({ locationKey: 'silesia-north', cell: NORTH_ARRIVAL }),
    );
  }

  async verifyWidePassageKeepsTheRow(): Promise<void> {
    await this.step(
      'The top hex of the three-hex east passage leads across and back along the same row',
      async () => {
        await this.standInSilesia();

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
}
