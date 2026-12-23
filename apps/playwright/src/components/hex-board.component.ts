import { coordinateKey } from '@framework/coordinate-key';
import { expect } from '@playwright/test';
import { BaseComponent } from '@framework/base-component';
import {
  MISSING_TEST_HOOKS_MESSAGE,
  unavailableTokenFixture,
  type TestHexCoordinates,
  type TestServerToken,
} from '@framework/test-api';
import type { TestHeroPlace } from '@web-test-api';

const HERO_MOVE_TIMEOUT_MS = 1_500;
const HERO_WALK_TIMEOUT_MS = 15_000;
const POLL_INTERVALS_MS = [100];
const TOOL_STATE_TIMEOUT_MS = 2_000;
const MAX_APPROACH_STEPS = 120;

export interface SquadFight {
  afterStep(): Promise<void>;
  attack(at: TestHexCoordinates): Promise<void>;
}

export type ExitSide = 'N' | 'S' | 'W' | 'E';

function positionKey(at: TestHexCoordinates | null): string {
  return at ? coordinateKey(at) : 'none';
}

export class HexBoardComponent extends BaseComponent {
  private get canvas() {
    return this.page.getByTestId('hex-board-canvas');
  }

  private get sceneRoot() {
    return this.page.getByTestId('map-scene-root');
  }

  private get board() {
    return this.page.getByTestId('hex-map');
  }

  async waitForReady(): Promise<void> {
    await expect(this.sceneRoot).toBeVisible();
    await expect(this.canvas).toHaveAttribute('data-ready', '1');
    await this.verifyTestHooksAreInstalled();
    await expect
      .poll(() => this.getHeroCoordinates(), { intervals: POLL_INTERVALS_MS })
      .not.toBeNull();
  }

  async verifyIsVisible(): Promise<void> {
    await expect(this.board).toBeVisible();
  }

  private async verifyTestHooksAreInstalled(): Promise<void> {
    const installed = await this.page.evaluate(() => Boolean(window.__HEXOFLAT_TEST__));
    if (!installed) throw new Error(MISSING_TEST_HOOKS_MESSAGE);
  }

  async getHeroCoordinates(): Promise<TestHexCoordinates | null> {
    return this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getHeroCoordinates());
  }

  async requireHeroCoordinates(): Promise<TestHexCoordinates> {
    const coordinates = await this.getHeroCoordinates();
    if (!coordinates) throw new Error('The hero has no coordinates on the board yet.');
    return coordinates;
  }

  async getNeighbors(coordinates: TestHexCoordinates): Promise<TestHexCoordinates[]> {
    return this.page.evaluate(
      (coord) => window.__HEXOFLAT_TEST__!.getNeighbors(coord),
      coordinates,
    );
  }

  async getDistance(from: TestHexCoordinates, to: TestHexCoordinates): Promise<number> {
    return this.page.evaluate(([a, b]) => window.__HEXOFLAT_TEST__!.getDistance(a, b), [
      from,
      to,
    ] as const);
  }

  async getTileHexobjectKey(at: TestHexCoordinates): Promise<string | null> {
    return unavailableTokenFixture(`world token at ${coordinateKey(at)}`);
  }

  async watchSprite(url: RegExp): Promise<() => Promise<void>> {
    const response = this.page.waitForResponse((r) => url.test(r.url()));
    return async () => {
      expect((await response).status()).toBe(200);
    };
  }

  async findTilesWithKey(key: string): Promise<TestHexCoordinates[]> {
    return (await this.getServerTilesWithKey(key)).map(({ coordinates }) => coordinates);
  }

  async countExistingNeighbours(coordinates: TestHexCoordinates): Promise<number> {
    return this.page.evaluate(
      (c) => window.__HEXOFLAT_TEST__!.countExistingNeighbours(c),
      coordinates,
    );
  }

  async readHeroCoordinates(): Promise<TestHexCoordinates | null> {
    return this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getHeroCoordinates());
  }

  async distanceBetween(from: TestHexCoordinates, to: TestHexCoordinates): Promise<number> {
    return this.page.evaluate(([a, b]) => window.__HEXOFLAT_TEST__!.getDistance(a, b), [
      from,
      to,
    ] as const);
  }

  private async tilePosition(coordinates: TestHexCoordinates): Promise<{ x: number; y: number }> {
    const fraction = await this.page.evaluate(
      (coord) => window.__HEXOFLAT_TEST__!.getTileFraction(coord),
      coordinates,
    );
    const box = await this.canvas.boundingBox();
    if (!box) throw new Error('hex-board-canvas has no bounding box — is the map rendered?');

    return { x: fraction.fx * box.width, y: fraction.fy * box.height };
  }

  async clickTile(coordinates: TestHexCoordinates): Promise<void> {
    await this.canvas.click({ position: await this.tilePosition(coordinates) });
  }

  private async getToolHoverCoordinates(): Promise<TestHexCoordinates | null> {
    return this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getToolHoverCoordinates());
  }

  /**
   * When a tool arms right next to its target, the interactions resolver's
   * default hover pick (the hero's first neighbour) can already land on
   * that same tile — the tool-hex-tile overlay's action button then sits
   * exactly on the pixel this method needs to move the mouse to, and a real
   * `.hover()` there gets stuck retrying against its own button forever.
   * Skip the physical move when the target is already hovered; the poll
   * below still confirms it.
   */
  async hoverTile(coordinates: TestHexCoordinates): Promise<void> {
    const current = await this.getToolHoverCoordinates();
    if (!current || coordinateKey(current) !== coordinateKey(coordinates)) {
      await this.canvas.hover({ position: await this.tilePosition(coordinates) });
    }

    await expect
      .poll(() => this.getToolHoverCoordinates(), {
        timeout: TOOL_STATE_TIMEOUT_MS,
        intervals: POLL_INTERVALS_MS,
      })
      .toEqual(coordinates);
  }

  async placeItemNextToHero(key: string): Promise<TestHexCoordinates> {
    return unavailableTokenFixture(`place item ${key}`);
  }

  async hoverTileForInfo(coordinates: TestHexCoordinates): Promise<void> {
    await this.canvas.hover({ position: await this.tilePosition(coordinates) });
  }

  async moveAwayFromBoard(): Promise<void> {
    await this.page.mouse.move(0, 0);
  }

  async waitForHeroTokenToSettle(): Promise<void> {
    await expect
      .poll(() =>
        this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getRenderStats().tokensSettled),
      )
      .toBe(true);
  }

  async armHandTool(): Promise<void> {
    await this.canvas.hover();
    await this.page.mouse.wheel(0, 100);

    await expect
      .poll(() => this.page.evaluate(() => window.__HEXOFLAT_TEST__!.isToolUsed()), {
        timeout: TOOL_STATE_TIMEOUT_MS,
        intervals: POLL_INTERVALS_MS,
      })
      .toBe(true);
  }

  async verifyHandToolIdle(): Promise<void> {
    expect(await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.isToolUsed())).toBe(false);
  }

  private async waitForHeroCoordinates(
    matches: (coordinates: TestHexCoordinates) => boolean,
  ): Promise<TestHexCoordinates> {
    const startedAt = Date.now();
    await expect
      .poll(
        async () => {
          const { coordinates, moving } = await this.page.evaluate(() => {
            const api = window.__HEXOFLAT_TEST__!;
            return { coordinates: api.getHeroCoordinates(), moving: api.isHeroMoving() };
          });
          if (coordinates && matches(coordinates)) return 'arrived';
          if (!moving && Date.now() - startedAt >= HERO_MOVE_TIMEOUT_MS) return 'stopped';
          return 'walking';
        },
        { timeout: HERO_WALK_TIMEOUT_MS, intervals: POLL_INTERVALS_MS },
      )
      .not.toBe('walking');

    const arrived = await this.requireHeroCoordinates();
    expect(matches(arrived), `the hero stopped at ${coordinateKey(arrived)}`).toBe(true);
    return arrived;
  }

  async moveOneStep(): Promise<TestHexCoordinates> {
    const from = await this.requireHeroCoordinates();
    const fromKey = coordinateKey(from);

    for (const candidate of await this.getNeighbors(from)) {
      await this.clickTile(candidate);
      try {
        return await this.waitForHeroCoordinates(
          (coordinates) => coordinateKey(coordinates) !== fromKey,
        );
      } catch {
        // Solid/occupied/out of bounds — try the next direction.
      }
    }

    throw new Error(
      `Hero at (${from.columnIndex}, ${from.rowIndex}) could not step onto any of its 6 neighbours.`,
    );
  }

  async moveOneDelveStep(): Promise<TestHexCoordinates> {
    const target = await this.page.evaluate(() =>
      window.__HEXOFLAT_TEST__!.findDelveStepOnServer(),
    );
    await this.walkByCommands([target]);
    return this.waitForHeroCoordinates((at) => coordinateKey(at) === coordinateKey(target));
  }

  async stepAwayFrom(target: TestHexCoordinates): Promise<TestHexCoordinates> {
    const from = await this.requireHeroCoordinates();
    const fromKey = coordinateKey(from);
    const candidates = await this.page.evaluate(
      ({ from, target }) => {
        const api = window.__HEXOFLAT_TEST__!;
        return api
          .getReachableNeighbors(from)
          .map((candidate) => ({ candidate, distance: api.getDistance(candidate, target) }))
          .sort((a, b) => b.distance - a.distance)
          .map((entry) => entry.candidate);
      },
      { from, target },
    );
    for (const candidate of candidates) {
      await this.clickTile(candidate);
      try {
        return await this.waitForHeroCoordinates(
          (coordinates) => coordinateKey(coordinates) !== fromKey,
        );
      } catch {}
    }
    throw new Error(
      `Hero at (${from.columnIndex}, ${from.rowIndex}) found no free hex to step to.`,
    );
  }

  async moveAwayFrom(target: TestHexCoordinates, minDistance = 2, maxSteps = 6): Promise<void> {
    for (let step = 0; step < maxSteps; step += 1) {
      const from = await this.requireHeroCoordinates();
      if ((await this.getDistance(from, target)) >= minDistance) return;
      await this.stepAwayFrom(target);
    }
    throw new Error(`Hero could not get ${minDistance} hexes away from the target.`);
  }

  async hoverNeighborWithKey(hexobjectKey: string): Promise<void> {
    const from = await this.requireHeroCoordinates();
    for (const candidate of await this.getNeighbors(from)) {
      if ((await this.getTileHexobjectKey(candidate)) === hexobjectKey) {
        await this.hoverTile(candidate);
        return;
      }
    }
    throw new Error(`No neighbouring hex holds "${hexobjectKey}".`);
  }

  async getFreeNeighbors(): Promise<TestHexCoordinates[]> {
    const from = await this.requireHeroCoordinates();
    return this.page.evaluate((at) => window.__HEXOFLAT_TEST__!.getReachableNeighbors(at), from);
  }

  async clickTileAndDismissDetails(coordinates: TestHexCoordinates): Promise<void> {
    await this.clickTile(coordinates);
  }

  async tryStepAndVerifyBlocked(): Promise<void> {
    const from = await this.requireHeroCoordinates();
    for (const candidate of await this.getNeighbors(from)) {
      await this.clickTile(candidate);
    }
    expect(positionKey(await this.getHeroCoordinates())).toBe(coordinateKey(from));
  }

  async moveAdjacentTo(target: TestHexCoordinates, maxSteps = 20): Promise<void> {
    for (let step = 0; step < maxSteps; step += 1) {
      const from = await this.requireHeroCoordinates();
      const distanceToTarget = await this.getDistance(from, target);
      if (distanceToTarget <= 1) return;

      const scored = await this.page.evaluate(
        ({ from, target }) => {
          const api = window.__HEXOFLAT_TEST__!;
          return api
            .getReachableNeighbors(from)
            .map((candidate) => ({ candidate, distance: api.getDistance(candidate, target) }));
        },
        { from, target },
      );

      // Prefer a step that strictly closes the distance; only fall back to a
      // same-distance "lateral" step (detouring around a solid obstacle —
      // e.g. the camping map's fireplace sitting on the one direct approach)
      // once none of those land. Ties are tried in getNeighbors' own order.
      const closer = scored
        .filter((entry) => entry.distance < distanceToTarget)
        .sort((a, b) => a.distance - b.distance);
      const lateral = scored.filter((entry) => entry.distance === distanceToTarget);

      let moved = false;
      for (const { candidate } of [...closer, ...lateral]) {
        const candidateKey = coordinateKey(candidate);
        await this.clickTile(candidate);
        try {
          await this.waitForHeroCoordinates(
            (coordinates) => coordinateKey(coordinates) === candidateKey,
          );
          moved = true;
          break;
        } catch {}
      }

      if (!moved) {
        throw new Error(
          `Stuck at (${from.columnIndex}, ${from.rowIndex}) — no forward or lateral neighbour ` +
            `toward (${target.columnIndex}, ${target.rowIndex}) was walkable.`,
        );
      }
    }

    throw new Error(`Did not reach a tile adjacent to the target within ${maxSteps} steps.`);
  }

  async walkAdjacentTo(
    target: TestHexCoordinates,
    viaCommands = false,
    fight?: SquadFight,
  ): Promise<void> {
    if (fight) {
      await this.fightAdjacentTo(target, fight);
      return;
    }
    const from = await this.requireHeroCoordinates();
    if ((await this.getDistance(from, target)) === 1) return;

    const approach = await this.findApproach(target, false);
    if (viaCommands) {
      await this.walkByCommands(approach.route);
    } else {
      await this.walkTo(approach.neighbor);
    }
    const targetKey = coordinateKey(approach.neighbor);
    await this.waitForHeroCoordinates((coordinates) => coordinateKey(coordinates) === targetKey);
  }

  private async fightAdjacentTo(target: TestHexCoordinates, fight: SquadFight): Promise<void> {
    for (let steps = 0; steps < MAX_APPROACH_STEPS; steps += 1) {
      const from = await this.requireHeroCoordinates();
      if ((await this.getDistance(from, target)) === 1) return;
      const safe = await this.page.evaluate(
        (at) => window.__HEXOFLAT_TEST__!.findSafeDelveStepOnServer(at),
        target,
      );
      if (safe) {
        await this.walkByCommands([safe]);
        await fight.afterStep();
        continue;
      }
      const [step] = (await this.findApproach(target, true)).route;
      if (await this.isSquadAt(step)) {
        await fight.attack(step);
      } else {
        await this.walkByCommands([step]);
        await fight.afterStep();
      }
    }
    throw new Error(`No arrival beside (${target.columnIndex}, ${target.rowIndex}).`);
  }

  private async findApproach(
    target: TestHexCoordinates,
    throughSquads: boolean,
  ): Promise<{ neighbor: TestHexCoordinates; route: TestHexCoordinates[] }> {
    const route = await this.page.evaluate(
      ({ at, through }) =>
        window.__HEXOFLAT_TEST__!.routeToHexOnServer(at, { beside: true, throughSquads: through }),
      { at: target, through: throughSquads },
    );
    const neighbor = route.at(-1);
    if (!neighbor) {
      throw new Error(`No walkable route beside (${target.columnIndex}, ${target.rowIndex}).`);
    }
    return { neighbor, route };
  }

  private async isSquadAt(at: TestHexCoordinates): Promise<boolean> {
    return unavailableTokenFixture(`squad at ${coordinateKey(at)}`);
  }

  private async walkByCommands(route: TestHexCoordinates[]): Promise<void> {
    await this.page.evaluate((path) => window.__HEXOFLAT_TEST__!.followRoute(path), route);
  }

  async walkTo(target: TestHexCoordinates): Promise<void> {
    if (coordinateKey(await this.requireHeroCoordinates()) === coordinateKey(target)) return;
    const route = await this.page.evaluate(
      (to) => window.__HEXOFLAT_TEST__!.routeToHexOnServer(to),
      target,
    );
    if (!route.length)
      throw new Error(`No walkable route to (${target.columnIndex}, ${target.rowIndex}).`);

    for (const [index, step] of route.entries()) {
      await this.clickTile(step);
      if (index === route.length - 1) return;
      const stepKey = coordinateKey(step);
      await this.waitForHeroCoordinates((coordinates) => coordinateKey(coordinates) === stepKey);
    }
  }

  async requireExitTile(side: ExitSide): Promise<TestHexCoordinates> {
    const exit = await this.page.evaluate(
      (wanted) => window.__HEXOFLAT_TEST__!.getExitTile(wanted),
      side,
    );
    if (!exit) throw new Error(`The board has no ${side} exit.`);
    return exit;
  }

  async verifyHeroMovedAwayFrom(previous: TestHexCoordinates): Promise<void> {
    expect(positionKey(await this.getHeroCoordinates())).not.toBe(coordinateKey(previous));
  }

  async waitForStepToFinish(): Promise<void> {
    await expect
      .poll(() => this.page.evaluate(() => window.__HEXOFLAT_TEST__!.isHeroMoving()), {
        message: 'the step command is finished',
        timeout: HERO_WALK_TIMEOUT_MS,
        intervals: POLL_INTERVALS_MS,
      })
      .toBe(false);
  }

  async readHeroPlace(): Promise<TestHeroPlace> {
    await this.waitForStepToFinish();
    const place = await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getHeroPlace());
    if (!place) throw new Error('The hero stands on no board.');
    return place;
  }

  async verifyHeroPlace(expected: Partial<TestHeroPlace>): Promise<void> {
    expect(await this.readHeroPlace()).toMatchObject(expected);
  }

  async verifyHeroSettledAt(expected: TestHexCoordinates): Promise<void> {
    await this.verifyHeroPlace({ cell: expected });
  }

  async stepTo(target: TestHexCoordinates): Promise<void> {
    await this.clickTile(target);
    await this.verifyHeroSettledAt(target);
  }

  async requireExploringStep(): Promise<TestHexCoordinates> {
    const step = await this.page.evaluate(() => window.__HEXOFLAT_TEST__!.findExploringStep());
    if (!step) throw new Error('No reachable hex beside the hero has unexplored neighbours.');
    return step;
  }

  async readExploredCells(): Promise<TestHexCoordinates[]> {
    const cells = await this.page.evaluate(
      (at) => window.__HEXOFLAT_TEST__!.getFogTiles(at),
      await this.requireHeroCoordinates(),
    );
    return cells.filter(({ revealed }) => revealed).map(({ coordinates }) => coordinates);
  }

  async verifyExploredCells(expected: TestHexCoordinates[]): Promise<void> {
    expect(await this.readExploredCells()).toEqual(expected);
  }

  async verifyTileHoldsHexobject(
    coordinates: TestHexCoordinates,
    hexobjectKey: string,
  ): Promise<void> {
    await expect
      .poll(() => this.getTileHexobjectKey(coordinates), { intervals: POLL_INTERVALS_MS })
      .toBe(hexobjectKey);
  }

  async getTilesWithKey(hexobjectKey: string): Promise<TestHexCoordinates[]> {
    return this.findTilesWithKey(hexobjectKey);
  }

  async requireSingleTileWithKey(hexobjectKey: string): Promise<TestHexCoordinates> {
    await this.verifyTileCountWithKey(hexobjectKey, 1);
    return (await this.getTilesWithKey(hexobjectKey))[0];
  }

  async getServerTilesWithKey(hexobjectKey: string): Promise<TestServerToken[]> {
    return this.page.evaluate(
      (key) => window.__HEXOFLAT_TEST__!.findTilesWithKeyOnServer(key),
      hexobjectKey,
    );
  }

  async verifyServerTileCountWithKey(hexobjectKey: string, count: number): Promise<void> {
    await expect
      .poll(async () => (await this.getServerTilesWithKey(hexobjectKey)).length, {
        timeout: 5_000,
        intervals: POLL_INTERVALS_MS,
      })
      .toBe(count);
  }

  async requireSingleServerTileWithKey(hexobjectKey: string): Promise<TestServerToken> {
    await this.verifyServerTileCountWithKey(hexobjectKey, 1);
    return (await this.getServerTilesWithKey(hexobjectKey))[0];
  }

  async verifyTileCountWithKey(hexobjectKey: string, count: number): Promise<void> {
    await expect
      .poll(async () => (await this.getTilesWithKey(hexobjectKey)).length, {
        timeout: 5_000,
        intervals: POLL_INTERVALS_MS,
      })
      .toBe(count);
  }

  async verifyLocation(locationKey: string): Promise<void> {
    await expect
      .poll(() => this.page.evaluate(() => window.__HEXOFLAT_TEST__!.getCurrentLocationKey()), {
        timeout: 10_000,
        intervals: POLL_INTERVALS_MS,
      })
      .toBe(locationKey);
  }

  async verifyHeroBesideTile(coordinates: TestHexCoordinates): Promise<void> {
    await expect
      .poll(
        async () => {
          const hero = await this.getHeroCoordinates();
          return hero ? this.getDistance(hero, coordinates) : null;
        },
        { timeout: 5_000, intervals: POLL_INTERVALS_MS },
      )
      .toBe(1);
  }

  async verifyTileIsCleared(coordinates: TestHexCoordinates): Promise<void> {
    await expect
      .poll(() => this.getTileHexobjectKey(coordinates), {
        timeout: 5_000,
        intervals: POLL_INTERVALS_MS,
      })
      .toBeNull();
  }
}
