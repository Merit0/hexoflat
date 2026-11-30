import { expect } from '@playwright/test';
import { BaseComponent } from '@framework/base-component';

export class DelveEntryComponent extends BaseComponent {
  private get panel() {
    return this.page.getByTestId('delve-entry');
  }

  async verifyQuestion(question: RegExp): Promise<void> {
    await expect(this.page.getByTestId('delve-entry-question')).toHaveText(question);
  }

  async confirm(): Promise<void> {
    await this.page.getByTestId('delve-entry-confirm').click();
    await expect(this.panel).toHaveCount(0);
  }

  async cancel(): Promise<void> {
    await this.page.getByTestId('delve-entry-cancel').click();
    await expect(this.panel).toHaveCount(0);
  }
}
