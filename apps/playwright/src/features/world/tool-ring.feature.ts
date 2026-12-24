import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import type { HandSlot } from '@components/tool-ring.component';
import type { TestHexCoordinates } from '@framework/test-api';

export class ToolRingFeature extends BaseFeature {
  private readonly campingMap = new CampingMapPage();

  async chooseTwoSides(): Promise<[TestHexCoordinates, TestHexCoordinates]> {
    return this.step('Choose two free hexes beside the hero', async () => {
      const [one, other] = await this.campingMap.hexBoard.getFreeNeighbors();
      if (!one || !other) throw new Error('The hero has fewer than two free hexes beside.');
      return [one, other];
    });
  }

  async takeWithWheel(near: TestHexCoordinates): Promise<void> {
    await this.step('Take the first hand with the mouse wheel', async () => {
      await this.campingMap.hexBoard.hoverTile(near);
      await this.campingMap.toolRing.turnWheel();
      await this.campingMap.toolRing.verifyHandIsOut('weapon');
      await this.campingMap.toolRing.verifyStandsOn(near);
    });
  }

  async useFromInventory(slot: HandSlot): Promise<void> {
    await this.step(`Press USE on the "${slot}" hand in Inventory`, async () => {
      await this.campingMap.toolRing.useHand(slot);
      await this.campingMap.toolRing.verifyHandIsOut(slot);
      await this.campingMap.toolRing.verifyUseIsClosed(slot);
    });
  }

  async useItemFromInventory(itemKey: string): Promise<void> {
    await this.step(`Press USE on "${itemKey}" in Inventory`, async () => {
      const itemId = await this.campingMap.inventory.getItemIdByKey(itemKey);
      await this.campingMap.inventory.useEquippedItem(itemId);
      await this.campingMap.toolRing.verifyIsOut(itemId);
    });
  }

  async switchWithWheelTo(slot: HandSlot, near: TestHexCoordinates): Promise<void> {
    await this.step(`Switch to the "${slot}" hand with the mouse wheel`, async () => {
      await this.campingMap.hexBoard.hoverTile(near);
      await this.campingMap.toolRing.turnWheel();
      await this.campingMap.toolRing.verifyHandIsOut(slot);
      await this.campingMap.toolRing.verifyStandsOn(near);
    });
  }

  async pointAt(cell: TestHexCoordinates): Promise<void> {
    await this.step('Point at a hex beside the hero and see the hand there', async () => {
      await this.campingMap.hexBoard.hoverTile(cell);
      await this.campingMap.toolRing.verifyStandsOn(cell);
    });
  }

  async clickAwayFromHero(): Promise<void> {
    await this.step('Click an explored hex two steps away from the hero', async () => {
      const { hexBoard } = this.campingMap;
      const hero = await hexBoard.requireHeroCoordinates();
      for (const cell of await hexBoard.readExploredCells()) {
        if ((await hexBoard.getDistance(hero, cell)) !== 2) continue;
        await hexBoard.clickTile(cell);
        return;
      }
      throw new Error('No explored hex two steps away from the hero.');
    });
  }

  async verifyStandsOn(cell: TestHexCoordinates): Promise<void> {
    await this.step('Verify the hand stands on the hex', () =>
      this.campingMap.toolRing.verifyStandsOn(cell),
    );
  }

  async putBackWithEscape(): Promise<void> {
    await this.step('Put the hand back with Escape', async () => {
      await this.campingMap.toolRing.pressEscape();
      await this.campingMap.toolRing.verifyIsPutBack();
    });
  }

  async putBackWithButton(): Promise<void> {
    await this.step('Put the hand back with the "-" button', async () => {
      await this.campingMap.toolRing.pressPutBack();
      await this.campingMap.toolRing.verifyIsPutBack();
    });
  }

  async verifyIsPutBack(): Promise<void> {
    await this.step('Verify no hand is on the map', () =>
      this.campingMap.toolRing.verifyIsPutBack(),
    );
  }
}
