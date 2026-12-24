import { expect } from '@playwright/test';
import { BaseComponent } from '@framework/base-component';
import { coordinateKey } from '@framework/coordinate-key';
import type { TestHexCoordinates } from '@framework/test-api';

export type HandSlot = 'weapon' | 'shield';

export class ToolRingComponent extends BaseComponent {
  private get toolHex() {
    return this.page.getByTestId('tool-hex-tile');
  }

  private hand(slot: HandSlot) {
    return this.page.getByTestId(new RegExp(`^equip-token-(?!use-button).+:hand:${slot}$`));
  }

  private useButton(slot: HandSlot) {
    return this.page.getByTestId(new RegExp(`^equip-token-use-button-.+:hand:${slot}$`));
  }

  async turnWheel(): Promise<void> {
    await this.page.mouse.wheel(0, 100);
  }

  async pressEscape(): Promise<void> {
    await this.page.keyboard.press('Escape');
  }

  async pressPutBack(): Promise<void> {
    await this.page.getByTestId('tool-hide-button').click();
  }

  async useHand(slot: HandSlot): Promise<void> {
    await this.hand(slot).hover();
    await this.useButton(slot).click();
  }

  async verifyUseIsClosed(slot: HandSlot): Promise<void> {
    await expect(this.hand(slot)).toBeVisible();
    await expect(this.useButton(slot)).toBeHidden();
  }

  async verifyHandIsOut(slot: HandSlot): Promise<void> {
    await this.verifyIsOut(new RegExp(`:hand:${slot}$`));
  }

  async verifyIsOut(toolId: string | RegExp): Promise<void> {
    await expect(this.toolHex).toHaveCount(1);
    await expect(this.toolHex).toBeVisible();
    await expect(this.toolHex).toHaveAttribute('data-tool-id', toolId);
  }

  async verifyStandsOn(cell: TestHexCoordinates): Promise<void> {
    await expect(this.toolHex).toHaveAttribute('data-cell', coordinateKey(cell));
  }

  async verifyIsPutBack(): Promise<void> {
    await expect(this.toolHex).toBeHidden();
  }
}
