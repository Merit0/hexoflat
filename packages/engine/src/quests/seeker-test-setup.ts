import type { ProgressState } from '../aggregates/progress-state';
import type { THexobject } from '../abstraction/hexobject-abstraction';
import { boardDocumentOf, type BoardDocument } from '../boards/board-document';
import { Complexity } from '../enums/complexity';
import type HexMapModel from '../map/models/hex-map-model';
import { openBoard } from '../world/open-board';
import { testGame } from '../world/game-boards-test-setup';
import { tokenAtHex } from '../world/token-commands';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { axialToOffset, coordinateKey, getHexNeighbors, offsetToAxial } from '../utils/hex-utils';
import { HERO, inventoryWith, progressWith } from './quest-test-setup';
import type { InventoryState } from '../inventory/inventory-state';
import { enterQuest, seekerOpenChest, seekerStep, type SeekerResult } from './seeker-actions';
import type { QuestRun, SeekerBoard } from './quest-state';
import { SEEKER_CATALOGUE } from './seeker-quests';
import type { QuestCatalogue } from './quest-definition';
import type { RuleRegistry } from './sequences/rules';
import { croupierOf } from '../world/game-boards';

const CENTER = { q: 12, r: 12 };

function openTestVisit(mapId: string, board: BoardDocument) {
  return openBoard(
    { kind: 'VISIT', mapId, locationKey: 'cave', worldSeed: mapId, board },
    { game: testGame() },
  ).map;
}

export function seekerTokenMap(floor: readonly IHexCoordinates[]): HexMapModel {
  const mapId = 'seeker-test-board';
  return openTestVisit(mapId, {
    name: mapId,
    width: Math.max(...floor.map(({ columnIndex }) => columnIndex)) + 1,
    height: Math.max(...floor.map(({ rowIndex }) => rowIndex)) + 1,
    complexity: Complexity.NORMAL,
    background: '',
    fogPolicy: 'FOG',
    cells: Object.fromEntries(floor.map((hex) => [coordinateKey(hex), {}])),
  });
}

export function forkSeekerBoard<T extends SeekerBoard>(board: T): T {
  const tokenMap = openTestVisit(board.tokenMap.name, boardDocumentOf(board.tokenMap.toJSON()));
  return { ...board, tokenMap };
}

export function chestTokenOf(board: SeekerBoard, run: QuestRun): THexobject {
  return tokenAtHex(board.tokenMap, run.chest!.hex)!;
}

function tileOn(board: SeekerBoard, hex: IHexCoordinates) {
  return board.tokenMap.cells.find(
    ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(hex),
  )!;
}

export function withChestAt<T extends SeekerBoard>(
  board: T,
  run: QuestRun,
  hex: IHexCoordinates,
): { board: T; run: QuestRun } {
  const forked = forkSeekerBoard(board);
  croupierOf(forked.tokenMap).moveToken(
    forked.tokenMap,
    chestTokenOf(forked, run).id,
    tileOn(forked, hex).coordinates,
  );
  const chest = tokenAtHex(forked.tokenMap, hex)!;
  if (chest.container)
    croupierOf(forked.tokenMap).changeTokenState(forked.tokenMap, {
      ...chest,
      container: { ...chest.container, at: offsetToAxial(hex) },
    });
  const moved = structuredClone(run);
  moved.chest = { ...moved.chest!, hex };
  return { board: forked, run: moved };
}

export function discBoard(radius = 7): SeekerBoard & { start: IHexCoordinates } {
  const floor: IHexCoordinates[] = [];
  for (let dq = -radius; dq <= radius; dq += 1) {
    for (let dr = Math.max(-radius, -dq - radius); dr <= Math.min(radius, -dq + radius); dr += 1) {
      floor.push(axialToOffset({ q: CENTER.q + dq, r: CENTER.r + dr }));
    }
  }
  const start = axialToOffset({ q: CENTER.q - radius + 1, r: CENTER.r });
  return { floor, start, tokenMap: seekerTokenMap(floor) };
}

export function seekerProgress(questId: string, will = 50): ProgressState {
  const progress = progressWith(will);
  progress.quests.active.push({ questId, progress: 0, state: 'active' });
  return progress;
}

export interface Started {
  progress: ProgressState;
  run: QuestRun;
  board: ReturnType<typeof discBoard>;
}

export function startQuest(
  questId: string,
  seed: string,
  will = 50,
  catalogue: QuestCatalogue = SEEKER_CATALOGUE,
  registry?: RuleRegistry,
): Started {
  const board = discBoard();
  const entered = enterQuest(
    seekerProgress(questId, will),
    { questId, catalogue, seed, board, start: board.start, atBoard: true, hasRun: false },
    { registry },
  );
  if (!entered.ok) throw new Error(`enter refused: ${entered.reason}`);
  return { progress: entered.progress, run: entered.run, board };
}

export function must(result: SeekerResult): Extract<SeekerResult, { ok: true }> {
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result;
}

export function followTruth(
  state: Started,
  steps: number,
  registry?: RuleRegistry,
): { progress: ProgressState; run: QuestRun; events: SeekerResult['events'] } {
  let { progress, run } = state;
  const events: SeekerResult['events'] = [];
  for (let i = 0; i < steps; i += 1) {
    const result = must(
      seekerStep(progress, run, run.trail[run.path.length], state.board, { registry }),
    );
    ({ progress, run } = result);
    events.push(...result.events);
  }
  return { progress, run, events };
}

export function decoyHexAround(run: QuestRun): IHexCoordinates {
  const trailKeys = new Set(run.trail.map(coordinateKey));
  const here = run.path.length > 0 ? run.path[run.path.length - 1].hex : run.start;
  const previous = run.path.length > 1 ? run.path[run.path.length - 2].hex : run.start;
  const found = getHexNeighbors(here).find((hex) => {
    const key = coordinateKey(hex);
    return key in run.revealed && !trailKeys.has(key) && key !== coordinateKey(previous);
  });
  if (!found) throw new Error('no decoy hex');
  return found;
}

export function openChestOf(
  state: Started,
  end: { progress: ProgressState; run: QuestRun },
  inventory: InventoryState = inventoryWith({}),
  tableId = 'seeker-1-chest-loot',
): SeekerResult {
  return seekerOpenChest(end.progress, end.run, state.board, { inventory, tableId });
}

export { HERO };

interface SavedSeekerToken {
  id: string;
  key: string;
  at: IHexCoordinates;
  state: Partial<THexobject>;
}

export function savedTokens(doc: { board: { board: object } }): SavedSeekerToken[] {
  return (doc.board.board as { tokens?: SavedSeekerToken[] }).tokens ?? [];
}
