import { expect } from '@playwright/test';
import { BaseComponent } from '@framework/base-component';
import { unavailableTokenFixture } from '@framework/test-api';

export class EquipmentYieldComponent extends BaseComponent {
  async verifyResources(
    resource: 'tree' | 'rock',
    amount: number,
    questId: string,
    progress: number,
  ): Promise<void> {
    await expect
      .poll(() =>
        this.page.evaluate(
          (id) =>
            window.__HEXOFLAT_TEST__!.getQuests().active.find((quest) => quest.questId === id)
              ?.progress,
          questId,
        ),
      )
      .toBe(progress);
    unavailableTokenFixture(`harvested ${amount} ${resource}`);
  }

  async verifyPending(bonus: number): Promise<void> {
    return unavailableTokenFixture(`pending harvest bonus ${bonus}`);
  }
}
