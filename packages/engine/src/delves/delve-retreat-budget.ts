import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { buildStaticBoard } from '../boards/build-static-board';
import { OPPOSITE_SIDE, type ExitSide } from '../boards/exits';
import { STATIC_DRAWINGS, type StaticBoardDrawing } from '../content/boards';
import { atlasNeighbour, expectedExitSides } from '../content/boards/atlas';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import { EHexActionType } from '../enums/hex-action-type';
import { KNOWLEDGE_RULES } from '../knowledge/math';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import {
  arrivalTiles,
  budgetBoard,
  nominalActionWill,
  shortestBudgetRoute,
  type BudgetBoard,
} from './delve-will-budget';
import { GameBoards } from '../world/game-boards';
import { tokenOn } from '../world/token-commands';

const { CAMPING_ENTRANCE, HOMELAND_GATE, CAVE_EXIT } = HEXOBJECT_KEYS;

export interface DelveSimulationEntrance {
  surface: StaticBoardDrawing;
  hex: IHexCoordinates;
  campRoute: { surfaceAccess: IHexCoordinates; outsideWill: number };
}

function measureOnSurface(
  map: HexMapModel,
  board: BudgetBoard,
  locationKey: string,
  { hex, campRoute }: Pick<DelveSimulationEntrance, 'hex' | 'campRoute'>,
) {
  const tileAt = (at: IHexCoordinates) =>
    map.cells.find(({ coordinates }) => coordinateKey(coordinates) === coordinateKey(at));
  const entrance = tileAt(hex);
  const gate = entrance ? tokenOn(map, entrance) : null;
  if (
    !entrance ||
    gate?.groupType !== EHexobjectGroup.CONSTRUCTION ||
    !gate.construction.delveProfileId
  )
    throw new Error(`Missing drawn delve entrance at ${locationKey}.${coordinateKey(hex)}`);
  const { delveProfileId: profileId } = gate.construction;
  const campGate = tileAt(campRoute.surfaceAccess);
  if (!campGate) throw new Error(`Missing camp route access on ${locationKey}`);
  const camp = arrivalTiles(map, board, campGate);
  const beside = arrivalTiles(map, board, entrance);
  if (!camp.length || !beside.length) throw new Error(`Walled-in gate for ${profileId}`);
  const out = Math.max(
    ...camp.map((tile) => shortestBudgetRoute(board, tile, beside)?.steps ?? Infinity),
  );
  const back = Math.max(
    ...beside.map((tile) => shortestBudgetRoute(board, tile, camp)?.steps ?? Infinity),
  );
  const entryWill = nominalActionWill(gate.hexobjectKey, EHexActionType.ENTER);
  const gateWill = entryWill + nominalActionWill(CAVE_EXIT, EHexActionType.ENTER);
  const will = (out + back) * KNOWLEDGE_RULES.worldStepCost + gateWill + campRoute.outsideWill;
  if (!Number.isFinite(will)) throw new Error(`No return route to camp for ${profileId}`);
  return { locationKey, profileId, hex, entryWill, will };
}

export function measureDelveRetreat(entrance: DelveSimulationEntrance) {
  const { surface, campRoute } = entrance;
  if (!Number.isFinite(campRoute.outsideWill) || campRoute.outsideWill < 0)
    throw new Error('Expected a nonnegative finite Will cost for travel outside the surface');
  const { map } = buildStaticBoard(surface, undefined, new GameBoards());
  return measureOnSurface(map, budgetBoard(map), surface.id, entrance);
}

function campGateOf(map: HexMapModel): HexTileModel | undefined {
  return map.cells.find((tile) => tokenOn(map, tile)?.hexobjectKey === CAMPING_ENTRANCE);
}

function exitOf(map: HexMapModel, side: ExitSide): HexTileModel | undefined {
  return map.cells.find(({ exit }) => exit === side);
}

function legSteps(board: BudgetBoard, from: readonly HexTileModel[], to: HexTileModel[]) {
  return Math.max(...from.map((tile) => shortestBudgetRoute(board, tile, to)?.steps ?? Infinity));
}

function neighbourCampRoute(surfaceId: string, map: HexMapModel, gateWill: number) {
  for (const side of expectedExitSides(surfaceId)) {
    const drawing = STATIC_DRAWINGS.find(({ id }) => id === atlasNeighbour(surfaceId, side));
    if (!drawing) continue;
    const { map: next } = buildStaticBoard(drawing, undefined, new GameBoards());
    const campGate = campGateOf(next);
    const arrival = exitOf(next, OPPOSITE_SIDE[side]);
    const leave = exitOf(map, side);
    if (!campGate || !arrival || !leave) continue;
    const board = budgetBoard(next);
    const camp = arrivalTiles(next, board, campGate);
    const steps =
      legSteps(board, camp, [arrival]) +
      legSteps(board, arrivalTiles(next, board, arrival), camp) +
      1;
    return {
      surfaceAccess: leave.coordinates,
      outsideWill: gateWill + steps * KNOWLEDGE_RULES.worldStepCost,
    };
  }
  throw new Error(`Supply a camp route for the delve entrance on ${surfaceId}`);
}

export function measureDelveRetreats(profileId?: string) {
  const outsideWill =
    nominalActionWill(HOMELAND_GATE, EHexActionType.ENTER) +
    nominalActionWill(CAMPING_ENTRANCE, EHexActionType.ENTER);
  return STATIC_DRAWINGS.flatMap((surface) => {
    const entrances = drawnDelveEntrances(surface.id).filter(
      (entrance) => profileId === undefined || entrance.profileId === profileId,
    );
    if (!entrances.length) return [];
    const { map } = buildStaticBoard(surface, undefined, new GameBoards());
    const board = budgetBoard(map);
    const campGate = campGateOf(map);
    const campRoute = campGate
      ? { surfaceAccess: campGate.coordinates, outsideWill }
      : neighbourCampRoute(surface.id, map, outsideWill);
    return entrances.map(({ hex }) => measureOnSurface(map, board, surface.id, { hex, campRoute }));
  });
}
