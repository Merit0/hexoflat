import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import { OpenCampingMapFeature } from './open-camping-map.feature';
import { ShieldMaxHealthFeature } from './shield-max-health.feature';
import { SwitchHeroBoardTabFeature } from './switch-hero-board-tab.feature';
import '@framework/test-api';

export class EquipmentSmartStepFeature extends BaseFeature {
  private readonly map = new CampingMapPage();
  private readonly shield = new ShieldMaxHealthFeature();

  async start(): Promise<void> {
    await this.step('Start in Silesia with Smart Step 5 in the bag', async () => {
      await new OpenCampingMapFeature().open();
      await this.page.evaluate(async () => {
        await window.__HEXOFLAT_TEST__!.grantLegacySmartStepToken(5);
        await window.__HEXOFLAT_TEST__!.prepareKnowledgeWorld(50, 'silesia');
      });
      await this.map.activeBoard.waitForReady();
    });
  }

  async equip(): Promise<void> {
    await this.step('Equip Smart Step through Inventory', () => this.shield.equipShield());
  }

  async walk(count: number): Promise<void> {
    await this.step(`Walk ${count} real world steps`, async () => {
      for (let index = 0; index < count; index++) {
        const target = await this.map.equipmentSmartStep.nextStep();
        await this.map.hexBoard.clickTile(target);
        await this.map.equipmentSmartStep.verifyPosition(target);
        await this.map.activeBoard.waitForReady();
        await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
      }
    });
  }

  async verify(current: number, paidSteps: number): Promise<void> {
    await this.step(`Verify ${current} Will and ${paidSteps} eligible steps`, async () => {
      await new SwitchHeroBoardTabFeature().switchTo('hero');
      await this.map.equipmentSmartStep.verifyProgress(current, paidSteps);
      await this.map.equipmentWill.verifyWill(current, 50);
    });
  }

  async visitCamp(current: number): Promise<void> {
    await this.step('Visit camp without resetting the step counter', async () => {
      await this.page.evaluate(
        (value) => window.__HEXOFLAT_TEST__!.prepareKnowledgeWorld(value, 'camping'),
        current,
      );
      await this.map.waitUntilReady();
    });
  }

  async reload(): Promise<void> {
    await this.step('Reload the server-held hero and step counter', async () => {
      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
      await this.map.reload();
      await this.map.activeBoard.waitForReady();
    });
  }
}
