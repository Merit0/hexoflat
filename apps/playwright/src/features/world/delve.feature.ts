import { expect } from '@playwright/test';
import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import { Tool } from '@config/hero-tool';
import { tokenCoordinates } from '@config/test-data';
import type { TestDelveEntrance, TestHexCoordinates } from '@framework/test-api';
import { OpenCampingMapFeature } from './open-camping-map.feature';
import { QuestRunFeature } from './quest-run.feature';
import { UseHeroToolFeature } from './use-hero-tool.feature';
import '@framework/test-api';

export type DelveEntranceToken = 'caveEntrance' | 'caveEntranceWest';

export interface DelveVisit {
  mapId: string;
  position: TestHexCoordinates;
}

const FULL_WILL = 50;

export class DelveFeature extends BaseFeature {
  private readonly map = new CampingMapPage();

  async standInSilesia(): Promise<void> {
    await this.step('Stand in Silesia with full Will', async () => {
      await new OpenCampingMapFeature().open();
      await this.relocateToSilesia();
    });
  }

  async goBackToSilesiaLeavingTheDelveOpen(): Promise<void> {
    await this.step('Move the hero to Silesia without leaving the delve', () =>
      this.relocateToSilesia(),
    );
  }

  async verifyEntranceCard(
    entrance: DelveEntranceToken,
    texts: { recommended: RegExp; state: RegExp },
  ): Promise<void> {
    await this.step(
      `The card of "${entrance}" shows the recommended Will and the state`,
      async () => {
        await this.map.hexBoard.walkAdjacentTo(tokenCoordinates(entrance), true);
        await this.map.hexBoard.waitForHeroTokenToSettle();
        await this.map.hexBoard.hoverTileForInfo(tokenCoordinates(entrance));
        await this.map.hexInfoTooltip.verifyNote(texts.recommended);
        await this.map.hexInfoTooltip.verifyTag(texts.state);
        await this.map.hexBoard.moveAwayFromBoard();
      },
    );
  }

  async cancelEntry(entrance: DelveEntranceToken, question: RegExp): Promise<void> {
    await this.step(`Cancel the entry through "${entrance}"`, async () => {
      await this.tryToEnter(entrance);
      await this.map.delveEntry.verifyQuestion(question);
      const will = await this.readWill();
      await this.map.delveEntry.cancel();
      await this.map.hexBoard.verifyLocation('silesia');
      expect(await this.readWill()).toBe(will);
      await this.verifyEntranceState(entrance, 'FREE');
    });
  }

  async enter(entrance: DelveEntranceToken): Promise<DelveVisit> {
    return this.step(`Enter the delve through "${entrance}"`, async () => {
      await this.refillWill();
      await this.tryToEnter(entrance);
      await this.map.delveEntry.confirm();
      await this.map.verifyUrlMatches(/\/world\/cave$/);
      await this.map.activeBoard.waitForReady();
      await this.map.hexBoard.verifyLocation('cave');
      return this.readVisit();
    });
  }

  async moveBeforeReload(): Promise<DelveVisit> {
    return this.step('Take a step and settle any ambush before reloading', async () => {
      const arrival = await this.readVisit();
      const position = await this.map.hexBoard.moveOneDelveStep();
      expect(position).not.toEqual(arrival.position);
      await this.finishWatcherBattle();
      await this.verifyLevel(2);
      const visit = await this.readVisit();
      expect(visit).toEqual({ mapId: arrival.mapId, position });
      return visit;
    });
  }

  async verifyLevel(n: number): Promise<void> {
    await this.step(`The board shows delve level ${n}`, () =>
      this.map.activeBoard.verifyDelveLevel(new RegExp(`^(Level ${n} of|Рівень ${n} з) \\d+$`)),
    );
  }

  async descend(): Promise<DelveVisit> {
    return this.step('Use the way down and enter level 2', async () => {
      await this.refillWill();
      const gate = await this.map.hexBoard.requireSingleTileWithKey('delve-descent');
      await this.map.hexBoard.walkAdjacentTo(gate, true);
      const departure = await this.readVisit();
      const will = await this.readWill();
      await this.useGate(gate);
      await this.verifyLevel(2);
      await this.map.activeBoard.waitForReady();
      expect(await this.readWill()).toBe(will - 2);
      expect((await this.readVisit()).mapId).not.toBe(departure.mapId);
      return departure;
    });
  }

  async reachBossLevel(): Promise<void> {
    await this.step('Reach the boss level of the delve', async () => {
      await this.descend();
      const [descent] = await this.map.hexBoard.getTilesWithKey('delve-descent');
      if (!descent) return;
      await this.refillWill();
      if (await this.map.hexBoard.isConstructionLocked(descent)) {
        const chest = await this.map.hexBoard.requireSingleTileWithKey('chest');
        await this.approachPastWatchers(chest);
        await this.useGate(chest);
      }
      await this.refillWill();
      await this.approachPastWatchers(descent);
      await this.useGate(descent);
      await this.verifyLevel(3);
      await this.map.activeBoard.waitForReady();
    });
  }

  async defeatBoss(): Promise<void> {
    await this.step('Defeat the boss and see the exit portal', async () => {
      await this.map.hexBoard.verifyTileCountWithKey('delve-exit-portal', 0);
      const boss = await this.map.hexBoard.requireSingleTileWithKey('bone-court');
      await this.refillWill();
      await this.approachPastWatchers(boss);
      await this.map.hexBoard.verifyTileCountWithKey('bone-court', 0);
      await this.map.hexBoard.verifyTileCountWithKey('delve-exit-portal', 1);
    });
  }

  async leaveThroughBossPortal(entrance: DelveEntranceToken): Promise<void> {
    await this.step('Take the boss portal to the closed entrance', async () => {
      const portal = await this.map.hexBoard.requireSingleTileWithKey('delve-exit-portal');
      await this.refillWill();
      await this.approachPastWatchers(portal);
      await this.useGate(portal);
      await this.map.verifyUrlMatches(/\/world\/silesia$/);
      await this.map.activeBoard.waitForReady();
      await this.map.hexBoard.verifyHeroBesideTile(tokenCoordinates(entrance));
      await this.verifyEntranceState(entrance, 'CLOSED');
    });
  }

  async completeEntryQuest(): Promise<void> {
    await this.step('Solve the entry quest and see the descent on level 1', async () => {
      await this.map.hexBoard.verifyTileCountWithKey('delve-descent', 0);
      const marker = await this.map.hexBoard.requireSingleTileWithKey('delve-entry-quest');
      await this.map.hexBoard.walkAdjacentTo(marker, true);
      const origin = await this.readVisit();
      await this.useGate(marker);
      await this.map.questField.waitForReady();
      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.solveFirstSeekerTrail());
      await new QuestRunFeature().openChest();
      await this.map.questBoard.returnToDelve();
      await this.map.activeBoard.waitForReady();
      await this.verifyStandsIn(origin);
      await this.verifyLevel(1);
      const descent = await this.map.hexBoard.requireSingleTileWithKey('delve-descent');
      expect(
        await this.page.evaluate(
          (at) =>
            window.__HEXOFLAT_TEST__!.getFogTiles(at).find(({ distance }) => distance === 0)
              ?.revealed,
          descent,
        ),
      ).toBe(true);
    });
  }

  async ascend(): Promise<void> {
    await this.step('Use the free way up and return to level 1', async () => {
      const gate = await this.map.hexBoard.requireSingleTileWithKey('cave-exit');
      await this.map.hexBoard.walkAdjacentTo(gate, true);
      await this.map.hexBoard.waitForHeroTokenToSettle();
      await this.map.hexBoard.hoverTileForInfo(gate);
      await this.map.hexInfoTooltip.verifyTitle(/^(Way Up|Шлях нагору)$/);
      await this.map.hexInfoTooltip.verifyActionCost(/^(Free|Безкоштовно)$/);
      const will = await this.readWill();
      await this.useGate(gate);
      await this.verifyLevel(1);
      await this.map.activeBoard.waitForReady();
      expect(await this.readWill()).toBe(will);
    });
  }

  async leaveThroughTheEntrance(entrance: DelveEntranceToken, viaCommands = false): Promise<void> {
    await this.step(`Leave the delve and stand beside "${entrance}"`, async () => {
      const gate = await this.map.hexBoard.requireSingleTileWithKey('cave-exit');
      await this.map.hexBoard.walkAdjacentTo(gate, viaCommands);
      const will = await this.readWill();
      await this.useGate(gate);
      await this.map.verifyUrlMatches(/\/world\/silesia$/);
      await this.map.activeBoard.waitForReady();
      await this.map.hexBoard.verifyHeroBesideTile(tokenCoordinates(entrance));
      await this.map.activeBoard.verifyDelveLevelIsHidden();
      expect(await this.readWill()).toBe(will);
    });
  }

  async reload(): Promise<void> {
    await this.step('Reload the page', async () => {
      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
      await this.map.reload();
      await this.map.activeBoard.waitForReady();
    });
  }

  async verifyStandsIn({ mapId, position }: DelveVisit): Promise<void> {
    await this.step('The hero stands on the same hex of the same cave', async () => {
      await this.map.verifyUrlMatches(/\/world\/cave$/);
      await this.map.hexBoard.verifyLocation('cave');
      await this.map.hexBoard.verifyHeroSettledAt(position);
      expect((await this.readVisit()).mapId).toBe(mapId);
    });
  }

  async verifyEntranceState(
    entrance: DelveEntranceToken,
    status: TestDelveEntrance['status'],
  ): Promise<void> {
    await this.step(`"${entrance}" is ${status}`, async () => {
      const { columnIndex, rowIndex } = tokenCoordinates(entrance);
      await expect
        .poll(() =>
          this.page.evaluate(
            (id) => window.__HEXOFLAT_TEST__!.getDelveEntrances()[id]?.status,
            `silesia.${columnIndex}-${rowIndex}`,
          ),
        )
        .toBe(status);
    });
  }

  private async tryToEnter(entrance: DelveEntranceToken): Promise<void> {
    const at = tokenCoordinates(entrance);
    await this.map.hexBoard.walkAdjacentTo(at, true);
    await this.useGate(at);
  }

  private async approachPastWatchers(target: TestHexCoordinates): Promise<void> {
    await this.map.hexBoard.walkAdjacentTo(target, true, () => this.finishWatcherBattle());
  }

  private async finishWatcherBattle(): Promise<void> {
    if (!(await this.map.hexBoard.isBattleEngaged())) return;
    await this.map.battleTab.verifyBoardOpen();
    await this.map.hexBoard.finishBattle('victory');
    await this.map.battleCollect.waitForCollecting();
    await this.map.battleCollect.leaveConfirmingIfAsked();
    await this.map.battleTab.verifyBoardClosed();
    await this.map.activeBoard.waitForReady();
  }

  private async useGate(at: TestHexCoordinates): Promise<void> {
    await this.map.hexBoard.waitForHeroTokenToSettle();
    await new UseHeroToolFeature(Tool.HAND).use();
    await this.map.hexBoard.hoverTile(at);
    await this.map.toolActionOverlay.triggerAction();
  }

  private async relocateToSilesia(): Promise<void> {
    await this.page.evaluate(
      (will) => window.__HEXOFLAT_TEST__!.prepareKnowledgeWorld(will),
      FULL_WILL,
    );
    await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
    await this.map.verifyUrlMatches(/\/world\/silesia$/);
    await this.map.activeBoard.waitForReady();
    await this.map.hexBoard.verifyLocation('silesia');
  }

  private async refillWill(): Promise<void> {
    await this.page.evaluate(async (will) => {
      window.__HEXOFLAT_TEST__!.setWill(will);
      await window.__HEXOFLAT_TEST__!.settleInventorySync();
    }, FULL_WILL);
  }

  private async readWill(): Promise<number> {
    const state = await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getKnowledge());
    if (!state) throw new Error('No Will state');
    return state.current;
  }

  private async readVisit(): Promise<DelveVisit> {
    const mapId = await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getHeldMapId());
    if (!mapId) throw new Error('The hero stands nowhere');
    return { mapId, position: await this.map.hexBoard.requireHeroCoordinates() };
  }
}
