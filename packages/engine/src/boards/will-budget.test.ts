import { describe, expect, it } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { buildStaticBoard } from './build-static-board';
import { measureBoard } from './measure-board';
import { runBoardPipeline } from './pipeline/run-board-pipeline';
import { SILESIA_BOARD } from '../content/boards/static/silesia';
import { getMeta } from '../content/content-accessors';
import { EHexActionType } from '../enums/hex-action-type';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { walledForBoardWalk } from '../content/squad-keys';
import { asSquad, type SquadObject } from '../squads/squad-state';
import { squadSees, squadVisionRange } from '../squads/squad-vision';
import { DELVE_PROFILES } from '../content/delves';
import { DELVE_LEVEL_KINDS, delveLevelBoard } from '../delves/delve-levels';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';

const SEEDS = 500;

function actionCost(key: THexobjectKey, action: EHexActionType): number {
  return getMeta(key).actions?.[action]?.willCost ?? 0;
}

interface Route {
  steps: number;
  squads: SquadObject[];
}

function zonesByTile(tiles: HexTileModel[]): Map<HexTileModel, SquadObject[]> {
  const zones = tiles.flatMap((tile) => {
    const squad = asSquad(tile.hexobject);
    return squad
      ? [{ squad, from: tile.coordinates, range: squadVisionRange(squad.creature.squad.members) }]
      : [];
  });
  return new Map(
    tiles.map((tile) => [
      tile,
      zones
        .filter(({ from, range }) => squadSees(from, range, tile.coordinates))
        .map(({ squad }) => squad),
    ]),
  );
}

function shorter(a: Route, b: Route): boolean {
  return a.steps < b.steps || (a.steps === b.steps && a.squads.length < b.squads.length);
}

function shortestRoute(
  tiles: HexTileModel[],
  start: IHexCoordinates,
  to: THexobjectKey,
  zones: Map<HexTileModel, SquadObject[]>,
  openedChest?: HexTileModel,
): Route | null {
  const open = new Map(
    tiles
      .filter(({ hexobject }) => !hexobject || !walledForBoardWalk(hexobject.hexobjectKey))
      .map((tile) => [coordinateKey(tile.coordinates), tile]),
  );
  const first = openedChest ?? open.get(coordinateKey(start));
  if (!first) return null;
  const best = new Map<HexTileModel, Route>();
  const origin: Route = { steps: 0, squads: zones.get(first) ?? [] };
  const queue = [{ tile: first, route: origin }];
  while (queue.length) {
    const { tile, route } = queue.shift()!;
    const known = best.get(tile);
    if (known && !shorter(route, known)) continue;
    best.set(tile, route);
    for (const hex of getHexNeighbors(tile.coordinates)) {
      const next = open.get(coordinateKey(hex));
      if (!next) continue;
      const squads = [...new Set([...route.squads, ...(zones.get(next) ?? [])])];
      queue.push({ tile: next, route: { steps: route.steps + 1, squads } });
    }
  }
  return besideObject(tiles, to)
    .map((hex) => open.get(coordinateKey(hex)))
    .map((tile) => tile && best.get(tile))
    .filter((route): route is Route => !!route)
    .reduce<Route | null>((a, b) => (!a || shorter(b, a) ? b : a), null);
}

function besideObject(tiles: HexTileModel[], key: THexobjectKey): IHexCoordinates[] {
  return getHexNeighbors(
    tiles.find(({ hexobject, hiddenObject }) => (hiddenObject ?? hexobject)?.hexobjectKey === key)!
      .coordinates,
  );
}

function fightCost(squads: readonly THexobjectKey[]): number {
  return squads.reduce(
    (will, squad) =>
      will + actionCost(squad, EHexActionType.SCOUT) + actionCost(squad, EHexActionType.ATTACK),
    0,
  );
}

function legCosts(tiles: HexTileModel[], to: THexobjectKey, extra: readonly THexobjectKey[]) {
  const zones = zonesByTile(tiles);
  const target = tiles.find(({ hexobject }) => hexobject?.hexobjectKey === to)?.hexobject;
  const locked = target?.groupType === EHexobjectGroup.CONSTRUCTION && target.construction.isLocked;
  return besideObject(tiles, HEXOBJECT_KEYS.CAVE_EXIT)
    .map((arrival) =>
      locked
        ? routeThroughChest(tiles, arrival, to, zones)
        : shortestRoute(tiles, arrival, to, zones),
    )
    .filter((route): route is Route => !!route)
    .map(({ steps, squads }) => ({
      fights: squads.length,
      will:
        steps +
        fightCost([
          ...squads.map(({ hexobjectKey }) => hexobjectKey),
          ...extra.filter((key) => !squads.some(({ hexobjectKey }) => hexobjectKey === key)),
        ]) +
        actionCost(to, EHexActionType.ENTER) +
        (locked ? actionCost(HEXOBJECT_KEYS.CHEST, EHexActionType.OPEN) : 0),
    }));
}

function routeThroughChest(
  tiles: HexTileModel[],
  arrival: IHexCoordinates,
  to: THexobjectKey,
  zones: Map<HexTileModel, SquadObject[]>,
): Route | null {
  const chest = tiles.find(({ hexobject }) => hexobject?.hexobjectKey === HEXOBJECT_KEYS.CHEST)!;
  const there = shortestRoute(tiles, arrival, HEXOBJECT_KEYS.CHEST, zones);
  const descent = shortestRoute(tiles, chest.coordinates, to, zones, chest);
  if (!there || !descent) return null;
  const guards = [...zones.values()]
    .flat()
    .filter(({ creature }) => creature.guards === chest.hexobject!.id);
  return {
    steps: there.steps + descent.steps,
    squads: [...new Set([...there.squads, ...guards, ...descent.squads])],
  };
}

describe('Will budget of a delve (REQ-BOARD-008)', () => {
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
    expect(actionCost(HEXOBJECT_KEYS.DELVE_DESCENT, EHexActionType.ENTER)).toBe(
      actionCost(HEXOBJECT_KEYS.CAVE_ENTRANCE, EHexActionType.ENTER),
    );
  });

  it.each(DELVE_PROFILES.map((profile) => [profile.id, profile] as const))(
    `REQ-BOARD-008 %s: on ${SEEDS} seeds every leg from an arrival hex to the next descent fits recommendedCapacity`,
    (_id, profile) => {
      let fought = 0;
      for (let i = 0; i < SEEDS; i += 1) {
        for (const kind of DELVE_LEVEL_KINDS) {
          const { recipe, params } = delveLevelBoard(profile, kind);
          const seed = `budget-${kind}-${i}`;
          const { tiles } = runBoardPipeline(recipe, { seed, params }).map;
          const boss = kind === 'boss';
          const legs = legCosts(
            tiles,
            boss ? HEXOBJECT_KEYS.DELVE_EXIT_PORTAL : HEXOBJECT_KEYS.DELVE_DESCENT,
            boss ? [profile.boss.squad] : [],
          );
          expect(legs.length, seed).toBeGreaterThan(0);
          for (const { will, fights } of legs) {
            expect(will, seed).toBeLessThanOrEqual(profile.recommendedCapacity);
            fought += fights;
          }
        }
      }
      expect(fought).toBeGreaterThan(0);
    },
    120_000,
  );
});
