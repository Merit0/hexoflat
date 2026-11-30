import { expect } from '@playwright/test';
import { BaseComponent } from '@framework/base-component';
import type { TestHexCoordinates } from '@framework/test-api';

export interface EffortExample {
  lhs: number;
  sign: string;
  rhs: number;
}

export class EffortStepComponent extends BaseComponent {
  private get panel() {
    return this.page.getByTestId('effort-step');
  }

  async findStep(): Promise<TestHexCoordinates> {
    const target = await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.findWorldStep());
    if (!target) throw new Error('No free hex beside the hero');
    return target;
  }

  async readExample(): Promise<EffortExample> {
    const question = this.page.getByTestId('effort-step-question');
    await expect(question).toHaveText(/^\s*\d+ [×÷] \d+ = \?\s*$/);
    const [lhs, sign, rhs] = ((await question.textContent()) ?? '').trim().split(' ');
    return { lhs: Number(lhs), sign, rhs: Number(rhs) };
  }

  async readChallengeId(): Promise<string> {
    const id = await this.panel.getAttribute('data-challenge');
    if (!id) throw new Error('The panel shows no example');
    return id;
  }

  async answer(value: number): Promise<void> {
    await this.page.getByTestId('effort-step-answer').fill(String(value));
    await this.page.getByTestId('effort-step-submit').click();
  }

  async verifyNewExample(previousId: string): Promise<void> {
    await expect(this.panel).not.toHaveAttribute('data-challenge', previousId);
    await expect(this.panel).toBeVisible();
    await expect(this.page.getByTestId('effort-step-answer')).toHaveValue('');
  }

  async verifyClosed(): Promise<void> {
    await expect(this.panel).toHaveCount(0);
  }
}
