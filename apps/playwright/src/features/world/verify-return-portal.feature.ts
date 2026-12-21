import { expect } from '@playwright/test';
import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import { OpenCampingMapFeature } from './open-camping-map.feature';
import { DragInventoryItemFeature } from './drag-inventory-item.feature';
import { SwitchHeroBoardTabFeature } from './switch-hero-board-tab.feature';
import { UseEquippedToolFeature } from './use-equipped-tool.feature';
import { UseHeroToolFeature } from './use-hero-tool.feature';
import { VerifyActionAlertFeature } from './verify-action-alert.feature';
import { VerifyInventoryFeature } from './verify-inventory.feature';
import { tokenCoordinates, HexobjectKeys } from '@config/test-data';
import { EquipSlot } from '@config/equip-slot';
import { Tool } from '@config/hero-tool';
import '@framework/test-api';

const WILL_FOR_THE_TRIP = 40;
const TELEPORT_RANK_FOR_FIVE_WILL = 6;
const SCROLL_PRICE = 5;
const UNLOCKED_RANK_ONE_PRICE = 10;
const CAVE_PRICE = 2;

export class VerifyReturnPortalFeature extends BaseFeature {
  private readonly map = new CampingMapPage();

  private async startInCamp(): Promise<void> {
    await new OpenCampingMapFeature().open();
    await new VerifyInventoryFeature().givenItem(HexobjectKeys.returnScroll, 5);
    await new VerifyInventoryFeature().verifyContainsItem(HexobjectKeys.returnScroll);
  }

  private async grantTeleport(rank: number): Promise<void> {
    await this.page.evaluate((value) => {
      window.__HEXOFLAT_TEST__!.setSkillRank('a_crest', 1);
      window.__HEXOFLAT_TEST__!.setSkillRank('a_teleport', value);
    }, rank);
  }

  private async goToSilesia(): Promise<void> {
    await this.page.evaluate(
      (current) => window.__HEXOFLAT_TEST__!.prepareKnowledgeWorld(current),
      WILL_FOR_THE_TRIP,
    );
    await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
    await this.page.goto('/world/silesia');
    await this.map.hexBoard.waitForReady();
  }

  private async scrollCount(): Promise<number> {
    return this.page.evaluate(
      (key) => window.__HEXOFLAT_TEST__!.getInventoryItemAmount(key),
      HexobjectKeys.returnScroll,
    );
  }

  private async currentWill(): Promise<number> {
    const state = await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getKnowledge());
    if (!state) throw new Error('No Will state');
    return state.current;
  }

  private async openPortalWithScroll(): Promise<{
    target: { columnIndex: number; rowIndex: number };
    oneWay: boolean;
  }> {
    await new SwitchHeroBoardTabFeature().switchTo('inventory');
    await new DragInventoryItemFeature().dragToEquipSlot(
      HexobjectKeys.returnScroll,
      EquipSlot.WEAPON,
    );
    await new UseEquippedToolFeature().use(HexobjectKeys.returnScroll);
    const { target, oneWay } = await this.map.hexBoard.hoverPortalTarget();
    await this.map.toolActionOverlay.triggerAction();
    return { target, oneWay };
  }

  private async enterAdjacentPortal(): Promise<void> {
    await new UseHeroToolFeature(Tool.HAND).use();
    await this.map.hexBoard.hoverNeighborWithKey(HexobjectKeys.returnPortal);
    await this.map.toolActionOverlay.triggerAction();
  }

  private async openPortalInSilesiaAndEnterCamp(): Promise<{
    target: { columnIndex: number; rowIndex: number };
    willBefore: number;
  }> {
    await this.startInCamp();
    await this.grantTeleport(TELEPORT_RANK_FOR_FIVE_WILL);
    await this.goToSilesia();
    const willBefore = await this.currentWill();
    const scrollsBefore = await this.scrollCount();
    const { target } = await this.openPortalWithScroll();

    await this.map.knowledge.verifyWill(willBefore - SCROLL_PRICE);
    await new VerifyInventoryFeature().verifyItemAmount(
      HexobjectKeys.returnScroll,
      scrollsBefore - 1,
    );
    await this.map.hexBoard.verifyTileHoldsHexobject(target, HexobjectKeys.returnPortal);

    await this.enterAdjacentPortal();
    await this.map.verifyUrlMatches(/\/world\/camping/);
    await this.map.hexBoard.waitForReady();
    await this.map.hexBoard.verifyLocation('camping');
    await this.map.knowledge.verifyWill(willBefore - SCROLL_PRICE);
    return { target, willBefore };
  }

  private async verifyCampPortalRemovedAfterReload(): Promise<void> {
    await this.page.evaluate(async () => {
      const api = window.__HEXOFLAT_TEST__!;
      const knowledge = api.getKnowledge();
      if (!knowledge) throw new Error('Hero knowledge unavailable after reload');
      await api.prepareKnowledgeWorld(knowledge.current, 'camping');
    });
    await this.map.hexBoard.waitForReady();
    await this.map.hexBoard.verifyServerTileCountWithKey(HexobjectKeys.returnPortal, 0);
  }

  async verifyRoundTripThroughThePortals(): Promise<void> {
    await this.step(
      'A scroll opens a portal to the camp and the same pair leads back',
      async () => {
        const { target } = await this.openPortalInSilesiaAndEnterCamp();

        const campPortal = await this.map.hexBoard.requireSingleTileWithKey(
          HexobjectKeys.returnPortal,
        );
        await this.map.hexBoard.verifyHeroBesideTile(campPortal);

        await this.enterAdjacentPortal();
        await this.map.verifyUrlMatches(/\/world\/silesia/);
        await this.map.hexBoard.waitForReady();
        await this.map.hexBoard.verifyLocation('silesia');
        await this.map.hexBoard.verifyHeroBesideTile(target);
        await this.map.hexBoard.verifyTileCountWithKey(HexobjectKeys.returnPortal, 0);

        await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());

        await this.map.reload();
        await this.map.hexBoard.waitForReady();
        await this.verifyCampPortalRemovedAfterReload();
      },
    );
  }

  async verifyLeavingByTheGateClosesThePair(): Promise<void> {
    await this.step('Leaving the camp by its own gate removes both portals', async () => {
      await this.openPortalInSilesiaAndEnterCamp();

      await this.map.hexBoard.moveAdjacentTo(tokenCoordinates('homelandGate'));
      await new UseHeroToolFeature(Tool.HAND).use();
      await this.map.hexBoard.hoverTile(tokenCoordinates('homelandGate'));
      await this.map.toolActionOverlay.triggerAction();

      await this.map.verifyUrlMatches(/\/world\/silesia/);
      await this.map.hexBoard.waitForReady();
      await this.map.hexBoard.verifyTileCountWithKey(HexobjectKeys.returnPortal, 0);

      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());

      await this.map.reload();
      await this.map.hexBoard.waitForReady();
      await this.verifyCampPortalRemovedAfterReload();
    });
  }

  async verifyCavePortalPairsWithTheCamp(): Promise<void> {
    await this.step(
      'A portal opened in the cave leads to the camp and back to the same cave hex',
      async () => {
        await this.startInCamp();
        await this.grantTeleport(TELEPORT_RANK_FOR_FIVE_WILL);
        await this.goToSilesia();

        const entrance = tokenCoordinates('caveEntrance');
        await this.map.hexBoard.moveAdjacentTo(entrance);
        const willBeforeCave = await this.currentWill();
        await new UseHeroToolFeature(Tool.HAND).use();
        await this.map.hexBoard.hoverTile(entrance);
        await this.map.toolActionOverlay.triggerAction();
        await this.map.verifyUrlMatches(/\/world\/cave/);
        await this.map.hexBoard.waitForReady();
        await this.map.knowledge.verifyWill(willBeforeCave - CAVE_PRICE);

        const { target, oneWay } = await this.openPortalWithScroll();
        expect(oneWay).toBe(false);
        await this.map.knowledge.verifyWill(willBeforeCave - CAVE_PRICE - SCROLL_PRICE);
        await this.map.hexBoard.verifyTileHoldsHexobject(target, HexobjectKeys.returnPortal);

        await this.enterAdjacentPortal();
        await this.map.verifyUrlMatches(/\/world\/camping/);
        await this.map.hexBoard.waitForReady();
        await this.map.hexBoard.verifyLocation('camping');
        const campPortal = await this.map.hexBoard.requireSingleTileWithKey(
          HexobjectKeys.returnPortal,
        );
        await this.map.hexBoard.verifyHeroBesideTile(campPortal);

        await this.enterAdjacentPortal();
        await this.map.verifyUrlMatches(/\/world\/cave/);
        await this.map.hexBoard.waitForReady();
        await this.map.hexBoard.verifyLocation('cave');
        await this.map.hexBoard.verifyHeroBesideTile(target);
        await this.map.hexBoard.verifyTileCountWithKey(HexobjectKeys.returnPortal, 0);
        await this.map.knowledge.verifyWill(willBeforeCave - CAVE_PRICE - SCROLL_PRICE);
      },
    );
  }

  async verifyScrollRefusedWithoutTeleportSkill(): Promise<void> {
    await this.step('Without the Teleport skill a scroll only says Angels can fly', async () => {
      await this.startInCamp();
      await this.goToSilesia();
      const willBefore = await this.currentWill();
      const scrollsBefore = await this.scrollCount();

      await new SwitchHeroBoardTabFeature().switchTo('inventory');
      await new DragInventoryItemFeature().dragToEquipSlot(
        HexobjectKeys.returnScroll,
        EquipSlot.WEAPON,
      );
      await new UseEquippedToolFeature().use(HexobjectKeys.returnScroll);
      await this.map.hexBoard.hoverPortalTargetRefusedAs('NOT_AN_ANGEL');
      await this.map.toolActionOverlay.triggerAction();

      await new VerifyActionAlertFeature().verifyIsShownMatching(
        /Only Angels can fly|Літати вміють лише ангели/,
      );
      await this.map.knowledge.verifyWill(willBefore);
      await new VerifyInventoryFeature().verifyItemAmount(
        HexobjectKeys.returnScroll,
        scrollsBefore,
      );
      await this.map.hexBoard.verifyTileCountWithKey(HexobjectKeys.returnPortal, 0);
    });
  }

  async verifyTeleportRankOneOpensThePortalForTenWill(): Promise<void> {
    await this.step('Teleport rank 1 lets a scroll open a portal for 10 Will', async () => {
      await this.startInCamp();
      await this.grantTeleport(1);
      await this.goToSilesia();
      const willBefore = await this.currentWill();
      const scrollsBefore = await this.scrollCount();

      const { target } = await this.openPortalWithScroll();

      await this.map.knowledge.verifyWill(willBefore - UNLOCKED_RANK_ONE_PRICE);
      await new VerifyInventoryFeature().verifyItemAmount(
        HexobjectKeys.returnScroll,
        scrollsBefore - 1,
      );
      await this.map.hexBoard.verifyTileHoldsHexobject(target, HexobjectKeys.returnPortal);
    });
  }
}
