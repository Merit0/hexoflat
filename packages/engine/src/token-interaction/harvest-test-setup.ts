import { runOf } from '../chests/chest-test-setup';
import type { ToolAction } from '../enums/hex-action-type';
import { emptyInventoryState, mintItem, type InventoryState } from '../inventory/inventory-state';
import { testItemToken } from '../tokens/item-token-test-setup';
import { projectWorldSnapshot } from '../world/client-projection';
import { HERO } from '../world/drawn-token-test-setup';
import { clientWorldSnapshotSchema, type ServerWorld } from '../world/server-world';
import type { WorldRun } from '../world/world-commands';
import { actOnToken } from './interact';

type HarvestTool = 'axe' | 'pickaxe';

export function holdTool(
  inventory: InventoryState,
  key: HarvestTool,
  slot: 'weapon' | 'shield',
  durability?: number,
): string {
  const item = mintItem(inventory, key, 1);
  const token = testItemToken(inventory.heroId, item.id, key)!;
  inventory.equip[slot] = {
    ...item,
    token: durability === undefined ? token : { ...token, durability },
  };
  return item.id;
}

export function toolRun(world: ServerWorld, will?: number) {
  const inventory = emptyInventoryState(HERO);
  const axe = holdTool(inventory, 'axe', 'weapon');
  const pickaxe = holdTool(inventory, 'pickaxe', 'shield');
  const run = runOf(world, { inventory });
  if (will !== undefined) run.progress.knowledge.current = will;
  return { run, axe, pickaxe };
}

export const harvest = (run: WorldRun, toolId: string, targetId: string, action: ToolAction) =>
  actOnToken(run, { toolId, targetId, action });

export function servedTo({ world, inventory }: WorldRun, id: string) {
  const sent: unknown = JSON.parse(
    JSON.stringify(projectWorldSnapshot(world, 'PLAYER', [], inventory.equip)),
  );
  return clientWorldSnapshotSchema.parse(sent).tokens.find((token) => token.id === id);
}

export const offeredTo = (run: WorldRun, id: string) =>
  servedTo(run, id)?.options.map(({ toolId, action }) => [toolId, action]);
