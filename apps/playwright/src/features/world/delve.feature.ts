import { coordinateKey } from '@framework/coordinate-key';
import { unavailableTokenFixture } from '@framework/test-api';
import { expect } from '@playwright/test';
import { BaseFeature } from '@framework/base-feature';
import { CampingMapPage } from '@pages/camping-map.page';
import { Tool } from '@config/hero-tool';
import { tokenCoordinates } from '@config/test-data';
import type { TestDelveEntrance, TestHexCoordinates } from '@framework/test-api';
import { OpenCampingMapFeature } from './open-camping-map.feature';
import { UseHeroToolFeature } from './use-hero-tool.feature';
import '@framework/test-api';

export type DelveEntranceToken = 'caveEntrance' | 'caveEntranceWest';

export interface DelveVisit {
  mapId: string;
  position: TestHexCoordinates;
}

const FULL_WILL = 50;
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
    return this.step('Take a step before reloading', async () => {
      const arrival = await this.readVisit();
      const position = await this.map.hexBoard.moveOneDelveStep();
      expect(position).not.toEqual(arrival.position);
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

  async failSecretPath(): Promise<void> {
    await this.step('Finish the wrong route and see the optional enemy', async () => {
      const origin = await this.readVisit();
      await this.walkSecretPath(true);
      await this.map.actionAlertBanner.verifyIsVisibleMatching(
        /secret path is lost|Таємний шлях втрачено/i,
      );
      await this.map.hexBoard.verifyServerTileCountWithKey('delve-descent', 0);
      await this.map.hexBoard.requireSingleTileWithKey('lone-skeleton');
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
      const at = coordinateKey(tokenCoordinates(entrance));
      await expect
        .poll(() =>
          this.page.evaluate(
            (id) => window.__HEXOFLAT_TEST__!.getDelveEntrances()[id]?.status,
            `${ENTRANCE_SURFACE[entrance]}.${at}`,
          ),
        )
        .toBe(status);
    });
  }

  private async walkSecretPath(lose: boolean): Promise<void> {
    return unavailableTokenFixture(lose ? 'wrong secret path choices' : 'secret path choices');
  }

  private async tryToEnter(entrance: DelveEntranceToken): Promise<void> {
    const at = tokenCoordinates(entrance);
    await this.map.hexBoard.walkAdjacentTo(at, true);
    await this.useGate(at);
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
