import { expect } from '@playwright/test';
import { BaseComponent } from '@framework/base-component';
import type { TestRenderStats } from '@framework/test-api';

export class ActiveBoardComponent extends BaseComponent {
  async verifyDelveLevel(text: RegExp): Promise<void> {
    await expect(this.page.getByTestId('delve-level')).toHaveText(text);
  }

  async verifyDelveLevelIsHidden(): Promise<void> {
    await expect(this.page.getByTestId('delve-level')).toBeHidden();
  }

  async verifyReady(): Promise<void> {
    const canvas = this.page.getByTestId('hex-board-canvas');
    await expect(canvas).toHaveCount(1);
    await expect(canvas).toBeVisible();
    await expect(canvas).toHaveAttribute('data-ready', '1');
    await expect.poll(async () => (await this.readRenderStats()).liveApps).toBe(1);
  }

  async readRenderStats(): Promise<TestRenderStats> {
    return this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getRenderStats());
  }

  async verifySharedTickerBackTo(baseline: number): Promise<void> {
    await expect
      .poll(async () => (await this.readRenderStats()).sharedTickerListeners, {
        message: 'animations left on the shared ticker after the board changed',
      })
      .toBeLessThanOrEqual(baseline);
  }

  async verifyHeroTokenSettled(): Promise<void> {
    await expect
      .poll(async () => (await this.readRenderStats()).heroTokenSettled, {
        message: 'the hero token reached the hex the hero stands on',
      })
      .toBe(true);
  }

  async waitForReady(): Promise<void> {
    await expect.poll(() => this.page.evaluate(() => Boolean(window.__HEXOFLAT_TEST__))).toBe(true);
    await this.verifyReady();
  }
}
