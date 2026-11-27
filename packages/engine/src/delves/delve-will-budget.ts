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
import { squadSees, squadVisionRange } from '../squads/squad-vision';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';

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
  const tile = map.tiles.find(
    ({ hexobject, hiddenObject }) => (hiddenObject ?? hexobject)?.hexobjectKey === key,
  );
  if (!tile) throw new Error(`Missing ${key} in delve budget`);
  return tile;
}

export interface BudgetBoard {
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
    range: squadVisionRange(squad.creature.squad.members),
  }));
  const adjacent = new Map<HexTileModel, HexTileModel[]>();
  const watches = new Map<HexTileModel, SquadObject[]>();
  const walkable = new Set<HexTileModel>();
  for (const tile of map.tiles) {
    const { hexobject, terrain, movementBlocked, coordinates } = tile;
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
  return { adjacent, walkable, watches, squads: groups.map(({ squad }) => squad) };
}

export function arrivalTiles(board: BudgetBoard, gate: HexTileModel): HexTileModel[] {
  return (board.adjacent.get(gate) ?? []).filter(
    (tile) => board.walkable.has(tile) && tile.hexobject?.collision !== EHexCollision.SOLID,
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

function shorter(a: Route, b: Route): boolean {
  return a.steps < b.steps || (a.steps === b.steps && a.fightWill < b.fightWill);
}

export function shortestBudgetRoute(
  board: BudgetBoard,
  start: HexTileModel,
  targets: readonly HexTileModel[],
  options: { opened?: HexTileModel; required?: readonly SquadObject[] } = {},
): Route | null {
  const goals = new Set(targets);
  const origin = route(0, [
    ...new Set([...(options.required ?? []), ...(board.watches.get(start) ?? [])]),
  ]);
  const queue = [{ tile: start, path: origin }];
  const best = new Map([[start, origin]]);
  let reached: Route | null = null;
  for (const { tile, path } of queue) {
    if (reached && path.steps > reached.steps) break;
    if (best.get(tile) !== path) continue;
    if (goals.has(tile)) {
      if (!reached || shorter(path, reached)) reached = path;
      continue;
    }
    if (reached) continue;
    for (const next of board.adjacent.get(tile) ?? []) {
      if (!board.walkable.has(next) && next !== options.opened) continue;
      const previous = best.get(next);
      if (previous && previous.steps < path.steps + 1) continue;
      const watches = board.watches.get(next) ?? [];
      const squads = watches.length ? [...new Set([...path.squads, ...watches])] : path.squads;
      const candidate =
        squads === path.squads ? { ...path, steps: path.steps + 1 } : route(path.steps + 1, squads);
      if (previous && !shorter(candidate, previous)) continue;
      best.set(next, candidate);
      queue.push({ tile: next, path: candidate });
    }
  }
  return reached;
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
  const object = target.hiddenObject ?? target.hexobject;
  if (
    object?.hexobjectKey === DELVE_DESCENT &&
    object.groupType === EHexobjectGroup.CONSTRUCTION &&
    object.construction.isLocked
  )
    return budgetObject(map, CHEST);
  return undefined;
}

export function measureDelveLegs(
  map: HexMapModel,
  targetKey: THexobjectKey,
  bossKey?: THexobjectKey,
): DelveLegCost[] {
  const board = budgetBoard(map);
  const target = budgetObject(map, targetKey);
  const ends = board.adjacent.get(target) ?? [];
  const arrivals = arrivalTiles(board, budgetObject(map, CAVE_EXIT));
  const required = board.squads.filter(({ hexobjectKey }) => hexobjectKey === bossKey);
  const chest = lockedChest(map, target);
  const enter = nominalActionWill(targetKey, EHexActionType.ENTER);
  if (!chest) {
    return arrivals.flatMap((arrival) => {
      const path = shortestBudgetRoute(board, arrival, ends, { required });
      return path ? [legCost(path, enter)] : [];
    });
  }
  const guards = board.squads.filter(({ creature }) => creature.guards === chest.hexobject?.id);
  const besideChest = board.adjacent.get(chest) ?? [];
  const open = nominalActionWill(CHEST, EHexActionType.OPEN);
  return arrivals.flatMap((arrival) => {
    const first = shortestBudgetRoute(board, arrival, besideChest, { required: guards });
    if (!first) return [];
    const last = shortestBudgetRoute(board, chest, ends, { required: first.squads });
    return last ? [legCost({ ...last, steps: first.steps + last.steps }, open + enter)] : [];
  });
}
