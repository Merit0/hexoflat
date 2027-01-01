import type { ToolAction } from '../enums/hex-action-type';
import { EHexActionType } from '../enums/hex-action-type';
import { emptyInventoryState } from '../inventory/inventory-state';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { outcomeOf } from '../world/back-outcome';
import { HERO } from '../world/drawn-token-test-setup';
import type { ServerWorld } from '../world/server-world';
import { tokenOnBoard } from '../world/token-commands';
import type { WorldRun } from '../world/world-commands';
import { pile } from './harvest-play-test-setup';

const SEED_LIMIT = 2000;

export function seedShowing({ map }: ServerWorld, id: string, wanted: string): string {
  const held = tokenOnBoard(map, id)!;
  for (let turn = 0; turn < SEED_LIMIT; turn += 1) {
    const seed = `production-${turn}`;
    const outcome = outcomeOf(held, seed);
    if (outcome?.type === 'TOKEN' && outcome.hexobjectKey === wanted) return seed;
  }
  throw new Error(`no seed shows ${wanted} on ${id}`);
}

export function productionPile(kind: THexobjectKey, count: number, wanted: string) {
  const { world, ids } = pile(kind, count);
  const top = ids.at(-1)!;
  return { world: { ...world, worldSeed: seedShowing(world, top, wanted) }, ids, top };
}

export const actionFor = (kind: string): ToolAction =>
  kind === 'tree' ? EHexActionType.CUT : EHexActionType.MINE;

export const bareHanded = <R extends WorldRun>(run: R): R => ({
  ...run,
  inventory: emptyInventoryState(HERO),
});
