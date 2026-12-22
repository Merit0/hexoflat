import { coordinateKey } from '@framework/coordinate-key';
import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import type { EffortExample } from '@components/effort-step.component';
import type { TestHexCoordinates } from '@framework/test-api';
import { OpenCampingMapFeature } from './open-camping-map.feature';
import '@framework/test-api';

function solve({ lhs, sign, rhs }: EffortExample): number {
  return sign === '×' ? lhs * rhs : lhs / rhs;
}

export class EffortStepFeature extends BaseFeature {
  private readonly map = new CampingMapPage();

  async standInSilesiaWithoutWill(): Promise<void> {
    await this.step('Stand in Silesia with no Will left', async () => {
      await new OpenCampingMapFeature().open();
      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.prepareKnowledgeWorld(0));
      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
      await this.map.verifyUrlMatches(/\/world\/silesia$/);
      await this.map.activeBoard.waitForReady();
      await this.map.knowledge.verifyWill(0);
    });
  }

  async askForAStep(): Promise<TestHexCoordinates> {
    return this.step('Click a free hex beside the hero', async () => {
      const target = await this.map.effortStep.findStep();
      await this.map.hexBoard.clickTile(target);
      await this.map.effortStep.readExample();
      return target;
    });
  }

  async answerCorrectly(): Promise<void> {
    await this.step('Answer the example correctly', async () => {
      await this.map.effortStep.answer(solve(await this.map.effortStep.readExample()));
      await this.map.effortStep.verifyClosed();
    });
  }

  async answerWrong(): Promise<void> {
    await this.step('Answer the example wrong and get a new one', async () => {
      const challengeId = await this.map.effortStep.readChallengeId();
      await this.map.effortStep.answer(solve(await this.map.effortStep.readExample()) + 1);
      await this.map.actionAlertBanner.verifyIsVisibleMatching(
        /Not quite\. Try again|Не так\. Спробуй ще/,
      );
      await this.map.effortStep.verifyNewExample(challengeId);
    });
  }

  async readPosition(): Promise<TestHexCoordinates> {
    return this.map.hexBoard.requireHeroCoordinates();
  }

  async verifyStandsAt(hex: TestHexCoordinates): Promise<void> {
    await this.step(`The hero stands at ${coordinateKey(hex)} with no Will`, async () => {
      await this.map.hexBoard.verifyHeroSettledAt(hex);
      await this.map.knowledge.verifyWill(0);
    });
  }

  async reload(): Promise<void> {
    await this.step('Reload the page', async () => {
      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
      await this.map.reload();
      await this.map.activeBoard.waitForReady();
    });
  }
}
