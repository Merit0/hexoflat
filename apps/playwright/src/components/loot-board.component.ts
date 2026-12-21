import { expect } from '@playwright/test';
import { BaseComponent } from '@framework/base-component';
import {
  unavailableTokenFixture,
  type TestGroundItem,
  type TestHexCoordinates,
} from '@framework/test-api';

const POLL_INTERVALS_MS = [50, 100, 200];
const SETTLE_TIMEOUT_MS = 10_000;

function coordinateKey(at: TestHexCoordinates): string {
  return `${at.columnIndex}:${at.rowIndex}`;
}

/**
 * Loot lying on the hex board and the chests it came from. State is asked of the app through
 * `window.__HEXOFLAT_TEST__`; the only locator is the canvas whose `data-ready` comes back once the
 * flying loot has landed.
 */
export class LootBoardComponent extends BaseComponent {
  async getGroundItems(): Promise<TestGroundItem[]> {
    return unavailableTokenFixture('ground loot');
  }

  async verifyLootFlying(): Promise<void> {
    return unavailableTokenFixture('loot flight');
  }

  async lootStartsFlying(withinMs: number): Promise<boolean> {
    return unavailableTokenFixture(`loot flight within ${withinMs} ms`);
  }

  async waitUntilLootHasLanded(): Promise<void> {
    return unavailableTokenFixture('landed loot');
  }

  async verifyChestState(at: TestHexCoordinates, state: 'full' | 'empty'): Promise<void> {
    return unavailableTokenFixture(`${state} chest at ${coordinateKey(at)}`);
  }

  async waitForGroundItems(atLeast: number): Promise<TestGroundItem[]> {
    await expect
      .poll(async () => (await this.getGroundItems()).length, {
        timeout: SETTLE_TIMEOUT_MS,
        intervals: POLL_INTERVALS_MS,
      })
      .toBeGreaterThanOrEqual(atLeast);
    return this.getGroundItems();
  }

  async verifyNoGroundItems(): Promise<void> {
    await expect
      .poll(async () => (await this.getGroundItems()).length, {
        timeout: SETTLE_TIMEOUT_MS,
        intervals: POLL_INTERVALS_MS,
      })
      .toBe(0);
  }

  async fillTheBagWith(itemKey: string): Promise<void> {
    await this.page.evaluate(async (key) => {
      const hooks = window.__HEXOFLAT_TEST__!;
      const size = hooks.getBag().length;
      hooks.setBag(Array.from({ length: size }, () => ({ key, amount: 1 })));
      await hooks.settleInventorySync();
    }, itemKey);
  }

  async putTheHandDown(): Promise<void> {
    await this.page.keyboard.press('Escape');
    await expect
      .poll(() => this.page.evaluate(() => window.__HEXOFLAT_TEST__!.isToolUsed()), {
        intervals: POLL_INTERVALS_MS,
      })
      .toBe(false);
  }

  async tryOpenChest(at: TestHexCoordinates): Promise<void> {
    return unavailableTokenFixture(`open chest at ${coordinateKey(at)}`);
  }
}
