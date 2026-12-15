import { expect } from '@playwright/test';
import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import { Tool } from '@config/hero-tool';
import { HexobjectKeys, tokenCoordinates } from '@config/test-data';
import type { TestDelveEntrance, TestHexCoordinates } from '@framework/test-api';
import { BattleFlowFeature } from './battle-flow.feature';
import { OpenCampingMapFeature } from './open-camping-map.feature';
import { SquadActionsFeature } from './squad-actions.feature';
import { SwitchHeroBoardTabFeature } from './switch-hero-board-tab.feature';
import { UseEquippedToolFeature } from './use-equipped-tool.feature';
import { UseHeroToolFeature } from './use-hero-tool.feature';
import '@framework/test-api';

export type DelveEntranceToken = 'caveEntrance' | 'caveEntranceWest';

export type LevelTwo = 'boss' | 'cave';

export interface FleeQuote {
  closedUntilDay: number;
  scrolls: number;
}

export interface DelveVisit {
  mapId: string;
  position: TestHexCoordinates;
}

const FULL_WILL = 50;
const LEVEL_TWO_SEED: Record<LevelTwo, string> = {
  boss: 'delve-boss-on-level-2',
  cave: 'delve-cave-on-level-2',
};
const GUARDED_KEY_SEED = 'delve-guarded-key-8';
const TELEPORT_RANK = 6;
const ENTRANCE_SURFACE = {
  caveEntrance: 'silesia',
  caveEntranceWest: 'silesia-north',
} as const;

export class DelveFeature extends BaseFeature {
  private readonly map = new CampingMapPage();

  async standInSilesia(): Promise<void> {
    await this.step('Stand in Silesia with full Will', async () => {
      await new OpenCampingMapFeature().open();
      await this.relocateToSilesia();
    });
  }

  async visitEntranceSurfaceLeavingTheDelveOpen(entrance: DelveEntranceToken): Promise<void> {
    await this.step('Move the hero to the entrance surface without closing the delve', () =>
      this.relocateToSilesia(ENTRANCE_SURFACE[entrance]),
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

  async enter(entrance: DelveEntranceToken): Promise<DelveVisit> {
    return this.step(`Enter the delve through "${entrance}"`, async () => {
      await this.refillWill();
      await this.tryToEnter(entrance);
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

  async reachBossLevel(levelTwo: LevelTwo): Promise<void> {
    await this.step(
      `Reach the boss level of the delve with a ${levelTwo} board on level 2`,
      async () => {
        await this.page.evaluate(
          (seed) => window.__HEXOFLAT_TEST__!.pinDelveSeed(seed),
          LEVEL_TWO_SEED[levelTwo],
        );
        await this.descend();
        if (levelTwo === 'boss') {
          await this.map.hexBoard.verifyServerTileCountWithKey('delve-descent', 0);
          await this.map.hexBoard.verifyServerTileCountWithKey('bone-court', 1);
          return;
        }
        const found = await this.map.hexBoard.requireSingleServerTileWithKey('delve-descent');
        const descent = found.coordinates;
        await this.refillWill();
        if (found.locked) await this.openGuardedChest();
        await this.refillWill();
        await this.approachPastWatchers(descent);
        await this.useGate(descent);
        await this.verifyLevel(3);
        await this.map.activeBoard.waitForReady();
      },
    );
  }

  async takeTheGuardedKeyOnLevelTwo(): Promise<void> {
    await this.step(
      'Open the guarded chest on level 2 and hold the key of its locked descent',
      async () => {
        await this.page.evaluate(
          (seed) => window.__HEXOFLAT_TEST__!.pinDelveSeed(seed),
          GUARDED_KEY_SEED,
        );
        await this.descend();
        const descent = await this.map.hexBoard.requireSingleServerTileWithKey('delve-descent');
        expect(descent.locked).toBe(true);
        await this.refillWill();
        await this.openGuardedChest();
        await expect.poll(() => this.countItem(HexobjectKeys.delveKey)).toBe(1);
      },
    );
  }

  async fleeABattleWithTheScroll(): Promise<FleeQuote> {
    return this.step('Start a battle on the level and flee it with the Return Scroll', async () => {
      await this.grantTeleport();
      await new BattleFlowFeature().putAReturnScrollInTheHand();
      await this.refillWill();
      const scrolls = await this.countItem(HexobjectKeys.returnScroll);
      const squad = new SquadActionsFeature();
      await squad.placeSquadNextToHero(HexobjectKeys.skeletonPack);
      await squad.aimHandAtSquad();
      await squad.attack();
      await squad.startBattle();
      await new SwitchHeroBoardTabFeature().switchTo('inventory');
      const question = await new UseEquippedToolFeature().useAcceptingTheQuestion(
        HexobjectKeys.returnScroll,
      );
      const day = /(?:until day|до дня) (\d+)$/.exec(question);
      expect(day, question).not.toBeNull();
      return { closedUntilDay: Number(day![1]), scrolls };
    });
  }

  async verifyTheFleeClosedTheDelve(
    entrance: DelveEntranceToken,
    { closedUntilDay, scrolls }: FleeQuote,
  ): Promise<void> {
    await this.step(
      `The hero is in the camp, "${entrance}" is closed by the flee and the key is gone`,
      async () => {
        await this.map.actionAlertBanner.verifyIsVisibleMatching(
          new RegExp(
            `(Delve closed: the hero fled\\. It opens on day|Похід закрито: герой утік\\. Відкриється в день) ${closedUntilDay}\\b`,
          ),
        );
        await this.map.verifyUrlMatches(/\/world\/camping$/);
        await this.map.battleTab.verifyBoardClosed();
        await this.map.activeBoard.waitForReady();
        await this.map.hexBoard.verifyLocation('camping');
        await this.map.activeBoard.verifyDelveLevelIsHidden();
        await expect
          .poll(() => this.readEntrance(entrance))
          .toEqual({
            status: 'CLOSED',
            closedUntilDay,
          });
        await expect.poll(() => this.countItem(HexobjectKeys.delveKey)).toBe(0);
        await expect.poll(() => this.countItem(HexobjectKeys.returnScroll)).toBe(scrolls - 1);
      },
    );
  }

  async defeatBoss(): Promise<void> {
    await this.step('Defeat the boss and see the exit portal', async () => {
      await this.map.hexBoard.verifyServerTileCountWithKey('delve-exit-portal', 0);
      const { coordinates: boss } =
        await this.map.hexBoard.requireSingleServerTileWithKey('bone-court');
      await this.refillWill();
      await this.approachPastWatchers(boss);
      if ((await this.map.hexBoard.getServerTilesWithKey('bone-court')).length > 0) {
        await this.useGate(boss);
        await this.map.battleTab.verifyBoardOpen();
        await this.finishWatcherBattle();
      }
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
      await this.map.verifyUrlMatches(new RegExp(`/world/${ENTRANCE_SURFACE[entrance]}$`));
      await this.map.activeBoard.waitForReady();
      await this.map.hexBoard.verifyHeroBesideTile(tokenCoordinates(entrance));
      await this.verifyEntranceState(entrance, 'CLOSED');
    });
  }

  async solveSecretPath(): Promise<void> {
    await this.step('Follow the numbers on level 1 and uncover the descent', async () => {
      await this.map.hexBoard.verifyServerTileCountWithKey('delve-entry-quest', 0);
      await this.map.hexBoard.verifyServerTileCountWithKey('delve-descent', 0);
      const origin = await this.readVisit();
      await this.walkSecretPath(false);
      expect((await this.readVisit()).mapId).toBe(origin.mapId);
      await this.verifyLevel(1);
      const descent = await this.map.hexBoard.requireSingleTileWithKey('delve-descent');
      await this.map.hexBoard.verifyHeroBesideTile(descent);
    });
  }

  async skipSecretPath(): Promise<void> {
    await this.step('Uncover the descent on level 1 through the server fixture', async () => {
      await this.map.hexBoard.verifyServerTileCountWithKey('delve-descent', 0);
      await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.solveDelveEntryPuzzle());
      await this.map.activeBoard.waitForReady();
      await this.verifyLevel(1);
      const descent = await this.map.hexBoard.requireSingleTileWithKey('delve-descent');
      await this.map.hexBoard.verifyHeroBesideTile(descent);
    });
  }

  async failSecretPath(): Promise<void> {
    await this.step('Finish the wrong route and see the optional enemy', async () => {
      const origin = await this.readVisit();
      await this.walkSecretPath(true);
      await this.map.actionAlertBanner.verifyIsVisibleMatching(
        /secret path is lost|Таємний шлях втрачено/i,
      );
      await this.map.hexBoard.verifyServerTileCountWithKey('delve-descent', 0);
      await this.map.hexBoard.requireSingleTileWithKey('lone-skeleton');
      expect(await this.map.hexBoard.isBattleEngaged()).toBe(false);
      expect((await this.readVisit()).mapId).toBe(origin.mapId);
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
      await this.map.verifyUrlMatches(new RegExp(`/world/${ENTRANCE_SURFACE[entrance]}$`));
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
            `${ENTRANCE_SURFACE[entrance]}.${columnIndex}-${rowIndex}`,
          ),
        )
        .toBe(status);
    });
  }

  private async walkSecretPath(lose: boolean): Promise<void> {
    let guessed = false;
    let lost = false;
    for (let value = 1; value <= 60; value += 1) {
      const choices = await this.page.evaluate(() =>
        window.__HEXOFLAT_TEST__!.getSecretPathChoices(),
      );
      const correct = choices.find((choice) => choice.value === value);
      const wrong: (typeof choices)[number] | undefined =
        lose && (lost || correct?.hint === false)
          ? choices.find((choice) => !choice.hint && (lost || choice.value !== value))
          : undefined;
      const next = wrong ?? correct;
      expect(next, 'visible numbered choice').toBeDefined();
      if (value === 1) expect(next!.hint).toBe(true);
      guessed ||= !next!.hint;
      lost ||= !!wrong;
      await this.map.hexBoard.clickTileAndWaitForHero(next!.at);
      const remaining = await this.page.evaluate(() =>
        window.__HEXOFLAT_TEST__!.getSecretPathChoices(),
      );
      if (remaining.length === 0) break;
    }
    expect(guessed).toBe(true);
    expect(lost).toBe(lose);
  }

  private async tryToEnter(entrance: DelveEntranceToken): Promise<void> {
    const at = tokenCoordinates(entrance);
    await this.map.hexBoard.walkAdjacentTo(at, true);
    await this.useGate(at);
  }

  private async approachPastWatchers(target: TestHexCoordinates): Promise<void> {
    await this.map.hexBoard.walkAdjacentTo(target, true, {
      afterStep: () => this.finishWatcherBattle(),
      attack: (squad) => this.attackSquad(squad),
    });
  }

  private async attackSquad(squad: TestHexCoordinates): Promise<void> {
    await this.refillWill();
    await this.useGate(squad);
    await this.map.battleTab.verifyBoardOpen();
    await this.finishWatcherBattle();
    await this.map.hexBoard.verifyTileIsEmpty(squad);
  }

  private async finishWatcherBattle(): Promise<void> {
    if (!(await this.map.hexBoard.isBattleEngaged())) return;
    await this.map.battleTab.verifyBoardOpen();
    await this.map.hexBoard.finishBattle('victory');
    await this.map.battleCollect.leaveConfirmingIfAsked();
    await this.map.battleTab.verifyBoardClosed();
    await this.map.activeBoard.waitForReady();
  }

  private async openGuardedChest(): Promise<void> {
    const { coordinates: chest } = await this.map.hexBoard.requireSingleServerTileWithKey('chest');
    await this.approachPastWatchers(chest);
    await this.useGate(chest);
    await expect
      .poll(
        async () =>
          (await this.map.hexBoard.isBattleEngaged()) ||
          (await this.map.hexBoard.getTilesWithKey('chest-open')).length > 0,
      )
      .toBe(true);
    if (await this.map.hexBoard.isBattleEngaged()) {
      await this.finishWatcherBattle();
      await this.useGate(chest);
    }
    await this.map.hexBoard.verifyTileCountWithKey('chest-open', 1);
  }

  private async grantTeleport(): Promise<void> {
    await this.page.evaluate(async (rank) => {
      window.__HEXOFLAT_TEST__!.setSkillRank('a_crest', 1);
      window.__HEXOFLAT_TEST__!.setSkillRank('a_teleport', rank);
      await window.__HEXOFLAT_TEST__!.settleInventorySync();
    }, TELEPORT_RANK);
  }

  private async countItem(key: string): Promise<number> {
    return this.page.evaluate(
      (item) => window.__HEXOFLAT_TEST__!.getInventoryItemAmount(item),
      key,
    );
  }

  private async readEntrance(entrance: DelveEntranceToken) {
    const { columnIndex, rowIndex } = tokenCoordinates(entrance);
    const state = await this.page.evaluate(
      (id) => window.__HEXOFLAT_TEST__!.getDelveEntrances()[id],
      `${ENTRANCE_SURFACE[entrance]}.${columnIndex}-${rowIndex}`,
    );
    return { status: state?.status, closedUntilDay: state?.closedUntilDay };
  }

  private async useGate(at: TestHexCoordinates): Promise<void> {
    await this.map.hexBoard.waitForHeroTokenToSettle();
    await new UseHeroToolFeature(Tool.HAND).use();
    await this.map.hexBoard.hoverTile(at);
    await this.map.toolActionOverlay.triggerAction();
  }

  private async relocateToSilesia(surface: 'silesia' | 'silesia-north' = 'silesia'): Promise<void> {
    await this.page.evaluate(
      ({ will, location }) => window.__HEXOFLAT_TEST__!.prepareKnowledgeWorld(will, location),
      { will: FULL_WILL, location: surface },
    );
    await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.settleInventorySync());
    await this.map.verifyUrlMatches(new RegExp(`/world/${surface}$`));
    await this.map.activeBoard.waitForReady();
    await this.map.hexBoard.verifyLocation(surface);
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
