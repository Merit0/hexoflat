import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import { OpenCampingMapFeature } from './open-camping-map.feature';
import { UseHeroToolFeature } from './use-hero-tool.feature';
import { Tool } from '@config/hero-tool';
import { tokenCoordinates } from '@config/test-data';
import '@framework/test-api';

export class WillEconomyFeature extends BaseFeature {
  private readonly map = new CampingMapPage();

  private async enterSilesia(will: number): Promise<void> {
    await new OpenCampingMapFeature().open();
    await this.page.evaluate(
      (current) => window.__HEXOFLAT_TEST__!.prepareKnowledgeWorld(current),
      will,
    );
    await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
    await this.page.goto('/world/silesia');
    await this.map.hexBoard.waitForReady();
  }

  async verifyPaidEntranceLocksWhenWillIsShort(): Promise<void> {
    await this.step('A paid entrance is locked with a warning when Will is short', async () => {
      const entrance = tokenCoordinates('caveEntrance');
      await this.enterSilesia(40);
      await this.map.hexBoard.moveAdjacentTo(entrance);
      await new UseHeroToolFeature(Tool.HAND).use();
      await this.map.hexBoard.hoverTile(entrance);
      await this.map.toolActionOverlay.verifyActionIsAffordable();
      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.setWill(1));
      await this.map.toolActionOverlay.verifyInsufficientWill();
    });
  }

  private async currentWill(): Promise<number> {
    const state = await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getKnowledge());
    if (!state) throw new Error('No Will state');
    return state.current;
  }

  async verifyEnteringCavePaysAndLeavingIsFree(cost: number): Promise<void> {
    await this.step('Entering the cave spends its price, leaving it is free', async () => {
      const entrance = tokenCoordinates('caveEntrance');
      await this.enterSilesia(40);
      await this.map.hexBoard.moveAdjacentTo(entrance);
      const before = await this.currentWill();
      await new UseHeroToolFeature(Tool.HAND).use();
      await this.map.hexBoard.hoverTile(entrance);
      await this.map.toolActionOverlay.triggerAction();
      await this.map.verifyUrlMatches(/\/world\/cave/);
      await this.map.knowledge.verifyWill(before - cost);

      await this.map.hexBoard.waitForReady();
      await new UseHeroToolFeature(Tool.HAND).use();
      await this.map.hexBoard.hoverNeighborWithKey('cave-exit');
      await this.map.toolActionOverlay.triggerAction();
      await this.map.verifyUrlMatches(/\/world\/silesia/);
      await this.map.knowledge.verifyWill(before - cost);
    });
  }
}
