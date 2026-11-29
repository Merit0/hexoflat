import { expect } from '@playwright/test';
import { BaseComponent } from '@framework/base-component';

export class DevBoardComponent extends BaseComponent {
  async openDiagnostics(): Promise<void> {
    const toggle = this.page.getByTestId('dev-board-panel-collapse-toggle');
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    await this.page.getByTestId('dev-board-diagnostics-tab').click();
    await expect(this.page.getByTestId('dev-board-diagnostics')).toBeVisible();
  }

  async verifyTrace(mapId: string, hash: string): Promise<void> {
    await expect(this.page.getByTestId('dev-board-diagnostics-map-id')).toHaveText(mapId);
    await expect(this.page.getByTestId('dev-board-diagnostics-hash')).toHaveText(hash);
    await expect(this.page.getByTestId('dev-board-diagnostics-attempts')).toBeVisible();
    await expect(this.page.getByTestId('dev-preview-seed')).toHaveCount(0);
  }

  async inspectAndRegeneratePreview(): Promise<void> {
    await this.page.getByTestId('dev-board-preview-tab').click();
    await expect(this.page.getByTestId('dev-board-diagnostics')).toHaveCount(0);
    const seed = this.page.getByTestId('dev-preview-seed');
    await expect(seed).toHaveText(/^[a-f0-9-]{36}$/);
    const previousSeed = await seed.textContent();
    await this.page
      .getByTestId(/^dev-preview-hex-/)
      .first()
      .click();
    await expect(this.page.getByTestId('dev-model-trace')).toBeVisible();
    await this.page.getByTestId('dev-model-other-seed').click();
    await expect(seed).not.toHaveText(previousSeed ?? '');
    await expect(this.page.getByTestId('dev-model-trace')).toHaveCount(0);
    await expect(this.page.getByTestId('dev-preview-grid')).toBeVisible();
  }
}
