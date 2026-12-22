import { coordinateKey } from '@framework/coordinate-key';
import { expect } from '@playwright/test';
import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import { QuestBoardFeature } from '@features/world/quest-board.feature';
import { QuestWorldEntryFeature } from './quest-world-entry.feature';
import type { QuestFieldHex, QuestFieldSnapshot } from '@components/quest-field.component';
import type { TestQuestOffer } from '@web-test-api';

export class QuestRunFeature extends BaseFeature {
  private readonly campingMap = new CampingMapPage();
  readonly board = new QuestBoardFeature();
  private offerId: string | null = null;

  private get field() {
    return this.campingMap.questField;
  }

  private get panel() {
    return this.campingMap.questBoard;
  }

  async openBoard(): Promise<void> {
    await this.board.open();
  }

  async startFirstTrail(): Promise<TestQuestOffer> {
    return this.step('Start the issued first-level trail', async () => {
      const entrance = new QuestWorldEntryFeature();
      const offer = await entrance.accept();
      await entrance.enterFromSilesia({ preserveQuestWill: true, approachWithPointer: false });
      await this.field.waitForReady();
      await this.panel.verifyRunCard();
      this.offerId = offer.id;
      return offer;
    });
  }

  async stepOnTrail(): Promise<void> {
    await this.step('Step to the hex that continues the numbers', async () => {
      const before = await this.field.read();
      const expected = before.path.length + 1;
      const target = this.forward(before).find((cell) => cell.number === expected);
      if (!target) throw new Error(`No reachable hex shows ${expected}`);
      await this.field.clickHex(target.hex);
      await this.field.verifyPathLength(before.path.length + 1);
    });
  }

  async stepOnTrailUntilStranded(): Promise<void> {
    await this.step('Take the step that spends the last Will', async () => {
      const before = await this.field.read();
      const target = this.forward(before).find((cell) => cell.number === before.path.length + 1);
      if (!target) throw new Error('No reachable hex continues the numbers');
      await this.field.clickHex(target.hex);
    });
  }

  async walkOnTrail(count: number): Promise<void> {
    await this.step(`Walk ${count} steps along the numbers`, async () => {
      for (let done = 0; done < count; done += 1) await this.stepOnTrail();
    });
  }

  async stepOffTrail(): Promise<void> {
    await this.step('Step to a hex that breaks the numbers', async () => {
      const before = await this.field.read();
      const expected = before.path.length + 1;
      const target = await this.roomiest(
        this.forward(before).filter((cell) => cell.number !== expected),
      );
      if (!target) throw new Error('No wrong hex to step on');
      await this.field.clickHex(target.hex);
      await this.field.verifyPathLength(before.path.length + 1);
    });
  }

  async stepOnAnyFreshHex(): Promise<void> {
    await this.step('Step to any hex not walked before', async () => {
      const before = await this.field.read();
      const walked = new Set(before.pathHexes.map((hex) => coordinateKey(hex)));
      const target = await this.roomiest(
        this.forward(before).filter(
          (cell) => !cell.footprint && !walked.has(coordinateKey(cell.hex)),
        ),
      );
      if (!target) throw new Error('Nothing to step on');
      await this.field.clickHex(target.hex);
      await this.field.verifyPathLength(before.path.length + 1);
    });
  }

  private async roomiest(cells: QuestFieldHex[]): Promise<QuestFieldHex | undefined> {
    const room = await this.field.fogAround(cells.map((cell) => cell.hex));
    return cells
      .map((cell, index) => ({ cell, room: room[index] }))
      .sort((a, b) => b.room - a.room)[0]?.cell;
  }

  async stepOnAnyFreshHexUntilTheChestAppears(): Promise<void> {
    await this.step('Keep stepping on fresh hexes until a chest appears', async () => {
      for (let guard = 0; guard < 12; guard += 1) {
        if ((await this.field.read()).chest) return;
        await this.stepOnAnyFreshHex();
      }
      await this.field.verifyChestShown();
    });
  }

  async followAFalseTrailUntilTheTreasureIsLost(): Promise<void> {
    await this.step('Keep stepping on fresh hexes until the treasure is lost', async () => {
      for (let guard = 0; guard < 12; guard += 1) {
        if ((await this.field.read()).phase === 'lost') return;
        await this.stepOnAnyFreshHex();
      }
      await this.field.verifyPhase('lost');
    });
  }

  async verifyTheTreasureIsLost(): Promise<void> {
    await this.step('Verify the treasure is lost: only leaving is offered', async () => {
      await this.field.verifyPhase('lost');
      await this.panel.verifyLostCard();
      await this.field.verifyNothingDrawnOrOffered();
      await this.verifyQuestResolved('lost');
    });
  }

  async verifyQuestResolved(outcome: 'treasure' | 'lost'): Promise<void> {
    await this.step('Verify the last step resolves the quest before leaving its map', async () => {
      const log = await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getQuests());
      expect(log.active.some((entry) => entry.questId === this.offerId)).toBe(false);
      expect(log.done['seeker-1'] ?? 0).toBe(outcome === 'treasure' ? 1 : 0);
      await this.field.waitForReady();
    });
  }

  async readWill(): Promise<number> {
    return this.step('Remember how much Will the hero has', () => this.panel.readWill());
  }

  async leaveTheLostMap(): Promise<void> {
    await this.step('Leave the map', async () => {
      await this.panel.leaveMap();
      await this.panel.verifyResult('lost');
    });
  }

  async readBag(): Promise<Record<string, number>> {
    return this.step('Remember what the bag holds', () => this.field.readBagTotals());
  }

  async verifyBagIs(expected: Record<string, number>): Promise<void> {
    await this.step('Verify the bag is unchanged', () => this.field.verifyBagTotals(expected));
  }

  async verifyWillIs(will: number): Promise<void> {
    await this.step(`Verify the Will is still ${will}`, () => this.board.verifyWill(will));
  }

  async stepBack(): Promise<void> {
    await this.step('Step back to the previous hex', async () => {
      const before = await this.field.read();
      const target = before.hexes.find((cell) => cell.step?.back);
      if (!target) throw new Error('No step back is offered');
      await this.field.clickHex(target.hex);
      await this.field.verifyPathLength(before.path.length - 1);
    });
  }

  async openChest(): Promise<void> {
    await this.step('Open the chest that appeared', async () => {
      await this.field.verifyChestShown();
      const { chest } = await this.field.read();
      if (!chest) throw new Error('No chest on the field');
      await this.field.armHand();
      await this.field.aimHandAt(chest);
      await this.field.verifyToolHexShown(true);
      await this.field.pressToolHex();
    });
  }

  async verifyHeroOnTheEmptiedChest(): Promise<void> {
    await this.step(
      'Verify the hero stands on the emptied chest and loot lies around',
      async () => {
        await this.field.verifyBoardSettled();
        await this.field.verifyPhase('collect');
        await this.field.verifyChestEmpty(true);
        await this.field.verifyToolHexShown(true);
        const field = await this.field.read();
        expect(field.position).toEqual(field.chest);
        expect(field.ground.length + (await this.countBag())).toBeGreaterThan(0);
        for (const stack of field.ground) expect(stack.quantity).toBeGreaterThan(0);
      },
    );
  }

  async takeEveryStack(): Promise<void> {
    await this.step('Take every stack lying on the field', async () => {
      const before = await this.field.readBagTotals();
      const { ground } = await this.field.read();
      const expected = { ...before };
      for (const stack of ground)
        expected[stack.itemKey] = (expected[stack.itemKey] ?? 0) + stack.quantity;
      await this.field.armHand();
      for (let taken = 0; taken < ground.length; taken += 1) {
        await this.field.aimHandAt(ground[taken].hex);
        await this.field.pressToolHex();
        await this.field.verifyGroundCount(ground.length - taken - 1);
        await this.field.verifyToolHexShown(true);
      }
      await this.field.verifyGroundCount(0);
      await this.field.verifyBagTotals(expected);
    });
  }

  async takeOneStack(): Promise<void> {
    await this.step('Take one stack and keep the rest on the ground', async () => {
      const before = await this.field.readBagTotals();
      const { ground } = await this.field.read();
      const [first] = ground;
      if (!first) throw new Error('No loot lies on the field');
      await this.field.armHand();
      await this.field.aimHandAt(first.hex);
      await this.field.pressToolHex();
      await this.field.verifyGroundCount(ground.length - 1);
      await this.field.verifyBagTotals({
        ...before,
        [first.itemKey]: (before[first.itemKey] ?? 0) + first.quantity,
      });
    });
  }

  async takeStackOf(itemKey: string): Promise<void> {
    await this.step(`Take the "${itemKey}" lying on the field`, async () => {
      const before = await this.field.readBagTotals();
      const { ground } = await this.field.read();
      const stack = ground.find((candidate) => candidate.itemKey === itemKey);
      if (!stack) throw new Error(`No "${itemKey}" dropped from the quest chest`);
      await this.field.armHand();
      await this.field.aimHandAt(stack.hex);
      await this.field.pressToolHex();
      await this.field.verifyGroundCount(ground.length - 1);
      await this.field.verifyBagTotals({
        ...before,
        [itemKey]: (before[itemKey] ?? 0) + stack.quantity,
      });
    });
  }

  async verifyOverweightSwordPickupWarning(): Promise<void> {
    await this.step(
      'Refuse an overweight sword with a visible warning and keep the hand active',
      async () => {
        await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.grantInventoryItem('sword', 5));
        await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
        const before = await this.field.readBagTotals();
        const { ground } = await this.field.read();
        const sword = ground.find((stack) => stack.itemKey === 'sword');
        if (!sword) throw new Error('No sword dropped from the quest chest');
        await this.field.armHand();
        await this.field.aimHandAt(sword.hex);
        await this.field.pressToolHex();
        await this.board.verifyWarning(/carry more|нести більше/i);
        await this.field.verifyGroundCount(ground.length);
        await this.field.verifyBagTotals(before);
        await this.field.verifyToolHexShown(true);
      },
    );
  }

  async stepOffTheChest(): Promise<void> {
    await this.step('Walk to a free neighbour hex for nothing', async () => {
      const before = await this.field.read();
      const target = before.hexes.find((cell) => cell.step?.cost === 0);
      if (!target) throw new Error('No free step is offered');
      await this.field.putTheHandDown();
      await this.field.clickHex(target.hex);
      await expect.poll(async () => (await this.field.read()).position).toEqual(target.hex);
    });
  }

  async clickTheChestWithTheMouse(): Promise<void> {
    await this.step('Click the opened chest with the mouse: nothing may change', async () => {
      const before = await this.field.readBagTotals();
      const { chest, ground } = await this.field.read();
      if (!chest) throw new Error('No chest on the field');
      await this.field.clickHex(chest);
      await this.field.verifyPhase('collect');
      await this.field.verifyGroundCount(ground.length);
      await this.field.verifyBagTotals(before);
    });
  }

  async verifyRefusal(pattern: RegExp): Promise<void> {
    await this.step(`Verify the refusal reads ${pattern}`, () => this.board.verifyWarning(pattern));
  }

  async reloadAndVerifyLootKept(): Promise<void> {
    await this.step('Reload and see the same loot, hexes and quantities', async () => {
      const before = await this.field.read();
      await this.reloadQuestField();
      await this.field.waitForReady();
      const after = await this.field.read();
      expect(after.phase).toBe(before.phase);
      expect(after.position).toEqual(before.position);
      expect(after.chest).toEqual(before.chest);
      expect(after.chestEmpty).toBe(before.chestEmpty);
      const byHex = (a: { hex: { columnIndex: number; rowIndex: number } }, b: typeof a) =>
        a.hex.columnIndex - b.hex.columnIndex || a.hex.rowIndex - b.hex.rowIndex;
      expect([...after.ground].sort(byHex)).toEqual([...before.ground].sort(byHex));
    });
  }

  async verifyNextCardOpen(templateId: string): Promise<void> {
    await this.step(`Verify a new "${templateId}" offer is open on the board`, async () => {
      const offer = await this.board.offer(templateId);
      await this.board.verifyCardState(offer.id, 'open');
    });
  }

  private async countBag(): Promise<number> {
    return Object.keys(await this.field.readBagTotals()).length;
  }

  async verifyPhase(phase: string): Promise<void> {
    await this.step(`Verify the run is in the ${phase} phase`, async () => {
      await this.field.verifyPhase(phase);
      await this.panel.verifyRunPhase(phase);
    });
  }

  async verifyChestShown(): Promise<void> {
    await this.step('Verify the chest is on the field', () => this.field.verifyChestShown());
  }

  async verifyStepCounter(step: number, total: number): Promise<void> {
    await this.step(`Verify the counter reads ${step} / ${total}`, () =>
      this.panel.verifyRunStep(new RegExp(`${step}\\s*/\\s*${total}`)),
    );
  }

  async verifyTrailRow(): Promise<void> {
    await this.step('Verify the trail row matches the walked numbers', async () => {
      await this.panel.verifyTrail((await this.field.read()).path);
    });
  }

  async verifyHintOnFirstStep(): Promise<void> {
    await this.step('Verify one hex glows gold at the start', async () => {
      const field = await this.field.read();
      expect(field.hintHex).not.toBeNull();
      expect(field.hexes.filter((cell) => cell.hint)).toHaveLength(1);
    });
  }

  async verifyExactlyOneHexContinues(): Promise<void> {
    await this.step('Verify exactly one reachable hex continues the numbers', async () => {
      const field = await this.field.read();
      const expected = field.path.length + 1;
      const matching = this.forward(field).filter((cell) => cell.number === expected);
      expect(matching).toHaveLength(1);
    });
  }

  async verifyStepPrices(stepCost: number, backCost: number): Promise<void> {
    await this.step(`Verify steps cost ${stepCost} and a step back ${backCost}`, async () => {
      const field = await this.field.read();
      expect(field.stepCost).toBe(stepCost);
      expect(field.backCost).toBe(backCost);
    });
  }

  async verifyFieldGone(): Promise<void> {
    await this.step('Verify the quest field is gone', async () => {
      await this.field.verifyIsClosed();
      await this.panel.verifyRunGone();
    });
  }

  async openTheChestAndReturnWhileTheLootFlies(): Promise<void> {
    await this.step('Open the chest and return to camp while the loot still flies', async () => {
      await this.openChest();
      await this.campingMap.lootBoard.verifyLootFlying();
      await this.panel.returnToCamp();
      await this.panel.verifyResult('treasure');
    });
  }

  async returnToCamp(): Promise<void> {
    await this.step('Return to camp', async () => {
      await this.panel.returnToCamp();
      await this.panel.verifyResult('treasure');
    });
  }

  async giveUp(): Promise<void> {
    await this.step('Give up and confirm', async () => {
      await this.panel.giveUp();
      await this.panel.verifyResult('left');
    });
  }

  async verifyResult(outcome: string): Promise<void> {
    await this.step(`Verify the result card says ${outcome}`, () =>
      this.panel.verifyResult(outcome),
    );
  }

  async dismissResult(): Promise<void> {
    await this.step('Dismiss the result card', async () => {
      await this.panel.dismissResult();
      await this.field.verifyIsClosed();
      await this.board.open();
    });
  }

  async setWill(will: number): Promise<void> {
    await this.step(`Set the hero's Will to ${will}`, async () => {
      await this.page.evaluate((value) => window.__HEXOFLAT_TEST__!.setWill(value), will);
      await this.board.verifyWill(will);
    });
  }

  async emptyTheBag(): Promise<void> {
    await this.step('Empty the bag, as a player stores the loot between runs', async () => {
      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.setBag([]));
      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
      await this.field.verifyBagTotals({});
    });
  }

  async snapshotOfTheStart(): Promise<string> {
    return this.step('Remember how the field looks at the start', async () => {
      const field = await this.field.read();
      return JSON.stringify(field.hexes.map((cell) => [cell.hex, cell.number]));
    });
  }

  async verifyStartDiffersFrom(previous: string): Promise<void> {
    await this.step('Verify this field differs from the previous run', async () => {
      const field = await this.field.read();
      expect(JSON.stringify(field.hexes.map((cell) => [cell.hex, cell.number]))).not.toBe(previous);
    });
  }

  private async reloadQuestField(): Promise<void> {
    await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
    await this.page.reload();
    await this.field.waitForReady();
  }

  async reloadMidRun(): Promise<QuestFieldSnapshot> {
    return this.step('Reload the page in the middle of the run', async () => {
      const before = await this.field.read();
      await this.reloadQuestField();
      await this.field.waitForReady();
      const after = await this.field.read();
      expect(after.phase).toBe(before.phase);
      expect(after.path).toEqual(before.path);
      expect(after.position).toEqual(before.position);
      expect(after.chest).toEqual(before.chest);
      expect(after.hexes.map((cell) => [cell.hex, cell.number])).toEqual(
        before.hexes.map((cell) => [cell.hex, cell.number]),
      );
      return after;
    });
  }

  private forward(field: QuestFieldSnapshot): QuestFieldHex[] {
    return field.hexes.filter((cell) => cell.step && !cell.step.back && cell.number !== null);
  }
}
