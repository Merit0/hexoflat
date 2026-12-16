import { EHexCollision, EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { isTerrainPassable } from '../boards/terrain';
import { getMeta } from '../content/content-accessors';
import { walledForBoardWalk } from '../content/squad-keys';
import { EHexActionType } from '../enums/hex-action-type';
import { KNOWLEDGE_RULES } from '../knowledge/math';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS, type THexobjectKey } from '../registry/hexobjects-registry';
import { placedSquads, type SquadObject } from '../squads/squad-state';
import { squadSees, squadWatchRadius } from '../squads/squad-vision';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { coveredOrTopTokenOn, tokenIdOn, tokenOn } from '../world/token-commands';

const { CAVE_EXIT, CHEST, DELVE_DESCENT } = HEXOBJECT_KEYS;

export function nominalActionWill(key: THexobjectKey, action: EHexActionType): number {
  return getMeta(key).actions?.[action]?.willCost ?? 0;
}

function squadWill(key: THexobjectKey): number {
  return (
    nominalActionWill(key, EHexActionType.SCOUT) + nominalActionWill(key, EHexActionType.ATTACK)
  );
}

export function budgetObject(map: HexMapModel, key: THexobjectKey): HexTileModel {
  const tile = map.tiles.find((cell) => coveredOrTopTokenOn(map, cell)?.hexobjectKey === key);
  if (!tile) throw new Error(`Missing ${key} in delve budget`);
  return tile;
}

export interface BudgetBoard {
  map: HexMapModel;
  adjacent: ReadonlyMap<HexTileModel, HexTileModel[]>;
  walkable: ReadonlySet<HexTileModel>;
  watches: ReadonlyMap<HexTileModel, SquadObject[]>;
  squads: readonly SquadObject[];
}

export function budgetBoard(map: HexMapModel): BudgetBoard {
  const byHex = new Map(map.tiles.map((tile) => [coordinateKey(tile.coordinates), tile]));
  const groups = placedSquads(map).map(({ tile, squad }) => ({
    at: tile.coordinates,
    squad,
    range: squadWatchRadius(squad.creature.squad, squad.creature.visionRange),
  }));
  const adjacent = new Map<HexTileModel, HexTileModel[]>();
  const watches = new Map<HexTileModel, SquadObject[]>();
  const walkable = new Set<HexTileModel>();
  for (const tile of map.tiles) {
    const { terrain, movementBlocked, coordinates } = tile;
    const hexobject = tokenOn(map, tile);
    if (
      !movementBlocked &&
      isTerrainPassable(terrain) &&
      (!hexobject || !walledForBoardWalk(hexobject.hexobjectKey))
    )
      walkable.add(tile);
    adjacent.set(
      tile,
      getHexNeighbors(coordinates).flatMap((hex) => byHex.get(coordinateKey(hex)) ?? []),
    );
    if (groups.length) {
      watches.set(
        tile,
        groups
          .filter(
            ({ at, range, squad }) => hexobject === squad || squadSees(at, range, coordinates),
          )
          .map(({ squad }) => squad),
      );
    }
  }
  return { map, adjacent, walkable, watches, squads: groups.map(({ squad }) => squad) };
}

export function arrivalTiles(
  map: HexMapModel,
  board: BudgetBoard,
  gate: HexTileModel,
): HexTileModel[] {
  return (board.adjacent.get(gate) ?? []).filter(
    (tile) => board.walkable.has(tile) && tokenOn(map, tile)?.collision !== EHexCollision.SOLID,
  );
}

interface Route {
  steps: number;
  squads: readonly SquadObject[];
  fightWill: number;
}

function route(steps: number, squads: readonly SquadObject[]): Route {
  return {
    steps,
    squads,
    fightWill: squads.reduce((will, squad) => will + squadWill(squad.hexobjectKey), 0),
  };
}

interface RouteOptions {
  opened?: HexTileModel;
  required?: readonly SquadObject[];
  ignoreStartWatch?: boolean;
}

function sameSquads(a: Route, b: Route): boolean {
  return a.squads.length === b.squads.length && a.squads.every((squad) => b.squads.includes(squad));
}

function cheapestFight(paths: readonly Route[]): Route | null {
  return paths.reduce<Route | null>(
    (best, path) => (!best || path.fightWill < best.fightWill ? path : best),
    null,
  );
}

function shortestRoutes(
  board: BudgetBoard,
  start: HexTileModel,
  targets: readonly HexTileModel[],
  options: RouteOptions = {},
): Route[] {
  const goals = new Set(targets);
  const atStart = options.ignoreStartWatch ? [] : (board.watches.get(start) ?? []);
  const origin = route(0, [...new Set([...(options.required ?? []), ...atStart])]);
  const queue = [{ tile: start, path: origin }];
  const seen = new Map([[start, [origin]]]);
  const reached: Route[] = [];
  for (const { tile, path } of queue) {
    if (reached.length && path.steps > reached[0].steps) break;
    if (goals.has(tile)) {
      if (!reached.some((other) => sameSquads(other, path))) reached.push(path);
      continue;
    }
    if (reached.length) continue;
    for (const next of board.adjacent.get(tile) ?? []) {
      if (!board.walkable.has(next) && next !== options.opened) continue;
      const previous = seen.get(next);
      const steps = path.steps + 1;
      if (previous && previous[0].steps < steps) continue;
      const watches = board.watches.get(next) ?? [];
      const squads = watches.length ? [...new Set([...path.squads, ...watches])] : path.squads;
      const candidate = squads === path.squads ? { ...path, steps } : route(steps, squads);
      if (previous?.some((other) => sameSquads(other, candidate))) continue;
      if (previous) previous.push(candidate);
      else seen.set(next, [candidate]);
      queue.push({ tile: next, path: candidate });
    }
  }
  return reached;
}

export function shortestBudgetRoute(
  board: BudgetBoard,
  start: HexTileModel,
  targets: readonly HexTileModel[],
  options: RouteOptions = {},
): Route | null {
  return cheapestFight(shortestRoutes(board, start, targets, options));
}

export interface DelveLegCost {
  steps: number;
  will: number;
  fights: number;
}

function legCost(path: Route, actionWill: number): DelveLegCost {
  return {
    steps: path.steps,
    will: path.steps * KNOWLEDGE_RULES.worldStepCost + path.fightWill + actionWill,
    fights: path.squads.length,
  };
}

function lockedChest(map: HexMapModel, target: HexTileModel): HexTileModel | undefined {
  const object = coveredOrTopTokenOn(map, target);
  if (
    object?.hexobjectKey === DELVE_DESCENT &&
    object.groupType === EHexobjectGroup.CONSTRUCTION &&
    object.construction.isLocked
  )
    return budgetObject(map, CHEST);
  return undefined;
}

function guardedChestRoute(
  board: BudgetBoard,
  chest: HexTileModel,
  ends: readonly HexTileModel[],
): (arrival: HexTileModel) => Route | null {
  const guards = board.squads.filter(
    ({ creature }) => creature.guards === (tokenIdOn(board.map, chest) ?? undefined),
  );
  const stands = board.adjacent.get(chest) ?? [];
  const afterOpen = shortestRoutes(board, chest, ends, { ignoreStartWatch: true });
  return (arrival) => {
    const approaches = shortestRoutes(board, arrival, stands, { required: guards });
    return cheapestFight(
      approaches.flatMap((first) =>
        afterOpen.map((last) =>
          route(first.steps + last.steps, [...new Set([...first.squads, ...last.squads])]),
        ),
      ),
    );
  };
}

export function measureDelveLegs(
  map: HexMapModel,
  targetKey: THexobjectKey,
  bossKey?: THexobjectKey,
): DelveLegCost[] {
  const board = budgetBoard(map);
  const target = budgetObject(map, targetKey);
  const ends = board.adjacent.get(target) ?? [];
  const arrivals = arrivalTiles(map, board, budgetObject(map, CAVE_EXIT));
  const required = board.squads.filter(({ hexobjectKey }) => hexobjectKey === bossKey);
  const chest = lockedChest(map, target);
  const enter = nominalActionWill(targetKey, EHexActionType.ENTER);
  const open = chest ? nominalActionWill(CHEST, EHexActionType.OPEN) : 0;
  const findPath = chest
    ? guardedChestRoute(board, chest, ends)
    : (arrival: HexTileModel) => shortestBudgetRoute(board, arrival, ends, { required });
  return arrivals.map((arrival) => {
    const path = findPath(arrival);
    if (!path)
      throw new Error(
        `No delve budget route from ${coordinateKey(arrival.coordinates)} to ${targetKey}`,
      );
    return legCost(path, open + enter);
  });
}
