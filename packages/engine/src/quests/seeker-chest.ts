import type { ProgressState } from '../aggregates/progress-state';
import type { DomainEvent } from '../commands/types';
import {
  createContainer,
  openInSpace,
  rollContainerContents,
  type ContainerState,
} from '../containers';
import { type DropContext } from '../tokens/drop-context';
import { questDropContext, questTokenSource } from './quest-drop-context';
import { lootTableOf } from '../content/loot-tables.content';
import type { IInventoryDraft } from '../inventory/apply-stock';
import type { InventoryState } from '../inventory/inventory-state';
import { lootNeighbours, pickupStack, type LootDrop, type LootNeighbour } from '../loot';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import {
  axialToOffset,
  coordinateKey,
  getHexNeighbors,
  hexDistance,
  offsetToAxial,
  type Axial,
} from '../utils/hex-utils';
import { floorKeys, positionOf, type QuestRun, type SeekerBoard } from './quest-state';
import { questChestSpace, type QuestChestOpening } from './quest-chest-space';
import { reject, type SeekerRefusal, type SeekerResult } from './seeker-result';
import { removeSeekerToken, seekerGround } from './seeker-board-tokens';

export interface QuestChestContext {
  inventory: InventoryState | undefined;
  tableId: string | undefined;
}

export function generateChestDrop(input: {
  seed: string;
  chestHex: IHexCoordinates;
  tableId: string | undefined;
  dropContext?: DropContext;
}): LootDrop[] {
  if (!input.dropContext) throw new Error('DROP_CONTEXT_REQUIRED: quest chest');
  const [drops] = rollContainerContents({
    kind: 'quest-chest',
    tables: [lootTableOf(input.tableId)],
    seed: input.seed,
    sourceId: input.seed,
    targetKey: coordinateKey(input.chestHex),
    dropContext: input.dropContext,
    tokenSource: questTokenSource({ seed: input.seed }),
  });
  return drops ?? [];
}

export function createSeekerChestContainer(
  run: QuestRun,
  hex: IHexCoordinates,
  tableId: string,
): ContainerState {
  return createContainer({
    id: coordinateKey(hex),
    kind: 'quest-chest',
    at: offsetToAxial(hex),
    tables: [lootTableOf(tableId)],
    seed: run.seed,
    sourceId: run.seed,
    targetKey: coordinateKey(hex),
    dropContext: questDropContext(run),
    tokenSource: questTokenSource(run),
  });
}

function sameHex(a: IHexCoordinates, b: IHexCoordinates): boolean {
  return coordinateKey(a) === coordinateKey(b);
}

export function questLootNeighbours(
  run: QuestRun,
  board: SeekerBoard,
  target: Axial,
): LootNeighbour[] {
  const floor = floorKeys(board);
  const ground = run.collect ? seekerGround(board, run.collect) : [];
  const taken = new Set(ground.map((item) => coordinateKey(item.hex)));
  taken.add(coordinateKey(positionOf(run)));
  if (run.chest) taken.add(coordinateKey(run.chest.hex));
  return lootNeighbours(target, (hex) => {
    const key = coordinateKey(axialToOffset(hex));
    return floor.has(key) ? !taken.has(key) : null;
  });
}

function seenAround(board: SeekerBoard, at: IHexCoordinates): string[] {
  const floor = floorKeys(board);
  return [at, ...getHexNeighbors(at)].map(coordinateKey).filter((key) => floor.has(key));
}

const CHEST_SPACE = questChestSpace({
  neighbours: questLootNeighbours,
  generate: ({ source, tableId }) =>
    generateChestDrop({
      seed: source.seed,
      chestHex: source.chest!.hex,
      tableId,
      dropContext: questDropContext(source),
    }),
  seen: seenAround,
});

export function seekerOpenChest(
  progress: ProgressState,
  source: QuestRun,
  board: SeekerBoard,
  context: QuestChestContext,
): SeekerResult {
  const opening: QuestChestOpening = {
    progress,
    source,
    board,
    inventory: context.inventory,
    tableId: context.tableId,
    result: null,
  };
  const draft: IInventoryDraft = { current: context.inventory!, events: [] };
  const target = source.chest?.hex ?? positionOf(source);
  const opened = openInSpace(CHEST_SPACE, opening, progress.knowledge.heroId, target, draft);
  if (!opened.ok)
    return { ok: false, reason: opened.reason as SeekerRefusal, events: opened.events };
  return {
    ok: true,
    progress,
    run: opening.result!,
    events: [...opened.events, ...draft.events],
    ...(source.chest!.kind === 'real' ? { inventory: draft.current } : {}),
  };
}

export function seekerCollectStep(
  progress: ProgressState,
  source: QuestRun,
  hex: IHexCoordinates,
  board: SeekerBoard,
): SeekerResult {
  const collect = source.collect;
  if (!collect) return reject(progress, source, 'WRONG_PHASE');
  if (hexDistance(collect.hero, hex) !== 1) return reject(progress, source, 'NOT_ADJACENT');
  if (!floorKeys(board).has(coordinateKey(hex))) {
    return reject(progress, source, 'HEX_NOT_REVEALED');
  }
  const blocked =
    seekerGround(board, collect).some((item) => sameHex(item.hex, hex)) ||
    (source.chest !== null && sameHex(source.chest.hex, hex));
  if (blocked) return reject(progress, source, 'HEX_BLOCKED');
  const run = structuredClone(source);
  run.collect!.hero = { ...hex };
  run.collect!.seen = [...new Set([...collect.seen, ...seenAround(board, hex)])];
  return {
    ok: true,
    progress,
    run,
    events: [
      {
        type: 'QUEST_MOVED',
        payload: { heroId: progress.knowledge.heroId, questId: run.offerId, hex },
      },
    ],
  };
}

export function seekerPickup(
  progress: ProgressState,
  source: QuestRun,
  hex: IHexCoordinates,
  inventory: InventoryState | undefined,
  board?: SeekerBoard,
): SeekerResult {
  const collect = source.collect;
  if (source.phase !== 'collect' || !collect) return reject(progress, source, 'WRONG_PHASE');
  if (!inventory) return reject(progress, source, 'NO_INVENTORY');
  const draft: IInventoryDraft = { current: inventory, events: [] };
  const picked = pickupStack({
    stacks: board ? seekerGround(board, collect) : collect.ground,
    isTarget: (candidate) => sameHex(candidate.hex, hex),
    adjacent: hexDistance(collect.hero, hex) === 1,
    bag: draft,
  });
  if (!picked.ok) return reject(progress, source, picked.reason);
  const item = picked.stack;
  const run = structuredClone(source);
  if (board?.tokenMap) removeSeekerToken(board.tokenMap, hex);
  else run.collect!.ground = picked.remaining;
  const taken: DomainEvent = {
    type: 'QUEST_LOOT_TAKEN',
    payload: {
      heroId: progress.knowledge.heroId,
      questId: run.offerId,
      hex,
      itemKey: item.itemKey,
      amount: item.amount,
    },
  };
  return { ok: true, progress, run, events: [taken, ...draft.events], inventory: draft.current };
}
