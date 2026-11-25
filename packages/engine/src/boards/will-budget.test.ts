import { describe, expect, it } from 'vitest';
import { buildStaticBoard } from './build-static-board';
import { measureBoard } from './measure-board';
import { runBoardPipeline } from './pipeline/run-board-pipeline';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { CAVE_MODEL } from '../content/boards/models/cave';
import { getMeta } from '../content/content-accessors';
import { EHexActionType } from '../enums/hex-action-type';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { isSquadKey, walledForBoardWalk } from '../content/squad-keys';
import { KNOWLEDGE_RULES } from '../knowledge/math';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';

const SEEDS = 500;

function actionCost(key: THexobjectKey, action: EHexActionType): number {
  return getMeta(key).actions?.[action]?.willCost ?? 0;
}

interface Route {
  steps: number;
  squads: THexobjectKey[];
}

function squadOn(tile: HexTileModel): THexobjectKey[] {
  const key = tile.hexobject?.hexobjectKey;
  return key && isSquadKey(key) ? [key] : [];
}

function shorter(a: Route, b: Route): boolean {
  return a.steps < b.steps || (a.steps === b.steps && a.squads.length < b.squads.length);
}

function shortestRoute(tiles: HexTileModel[], from: THexobjectKey, to: THexobjectKey): Route {
  const open = new Map(
    tiles
      .filter(({ hexobject }) => !hexobject || !walledForBoardWalk(hexobject.hexobjectKey))
      .map((tile) => [coordinateKey(tile.coordinates), tile]),
  );
  const around = (key: THexobjectKey) =>
    getHexNeighbors(tiles.find((tile) => tile.hexobject?.hexobjectKey === key)!.coordinates)
      .map((hex) => open.get(coordinateKey(hex)))
      .filter((tile): tile is HexTileModel => !!tile);

  const best = new Map<HexTileModel, Route>();
  const queue = around(from).map((tile) => ({ tile, route: { steps: 0, squads: squadOn(tile) } }));
  while (queue.length) {
    const { tile, route } = queue.shift()!;
    const known = best.get(tile);
    if (known && !shorter(route, known)) continue;
    best.set(tile, route);
    for (const hex of getHexNeighbors(tile.coordinates)) {
      const next = open.get(coordinateKey(hex));
      if (!next) continue;
      const squads = [...route.squads, ...squadOn(next)];
      queue.push({ tile: next, route: { steps: route.steps + 1, squads } });
    }
  }

  return around(to)
    .map((tile) => best.get(tile))
    .filter((route): route is Route => !!route)
    .reduce((a, b) => (shorter(b, a) ? b : a));
}

describe('Will budget of the silesia + cave trip (REQ-BOARD-008)', () => {
  const silesia = measureBoard(
    buildStaticBoard(SILESIA_BOARD).map,
    HEXOBJECT_KEYS.CAMPING_ENTRANCE,
  );
  const toCave = silesia.stepsToObject[HEXOBJECT_KEYS.CAVE_ENTRANCE] as number;

  it('silesia puts the cave entrance within 4 steps of the camping entrance', () => {
    expect(toCave).toBeGreaterThanOrEqual(0);
    expect(toCave).toBeLessThanOrEqual(4);
  });

  it('REQ-BOARD-008 a squad on the route costs its content SCOUT and ATTACK Will', () => {
    for (const squad of [
      HEXOBJECT_KEYS.BONE_COURT,
      HEXOBJECT_KEYS.SKELETON_PACK,
      HEXOBJECT_KEYS.LONE_SKELETON,
    ]) {
      expect(actionCost(squad, EHexActionType.SCOUT)).toBe(1);
      expect(actionCost(squad, EHexActionType.ATTACK)).toBe(2);
    }
  });

  it(`REQ-BOARD-008 a round trip to the cave treasure, scouting and attacking every squad on the route, fits the Will capacity on all ${SEEDS} seeds`, () => {
    const enterCost = actionCost(HEXOBJECT_KEYS.CAVE_ENTRANCE, EHexActionType.ENTER);
    const chestCost = actionCost(HEXOBJECT_KEYS.CHEST, EHexActionType.OPEN);
    let routesWithSquads = 0;

    for (let i = 0; i < SEEDS; i += 1) {
      const seed = `budget-${i}`;
      const cave = runBoardPipeline(CAVE_MODEL, { seed });
      const route = shortestRoute(cave.map.tiles, HEXOBJECT_KEYS.CAVE_EXIT, HEXOBJECT_KEYS.CHEST);
      expect(route.steps, seed).toBe(cave.measures?.stepsToObject[HEXOBJECT_KEYS.CHEST]);

      const fights = route.squads.reduce(
        (will, squad) =>
          will + actionCost(squad, EHexActionType.SCOUT) + actionCost(squad, EHexActionType.ATTACK),
        0,
      );
      if (fights > 0) routesWithSquads += 1;

      const trip = 2 * toCave + enterCost + 2 * route.steps + fights + chestCost;
      expect(trip, seed).toBeLessThanOrEqual(KNOWLEDGE_RULES.capacity);
    }

    expect(routesWithSquads).toBeGreaterThan(0);
  });
});
