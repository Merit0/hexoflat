import { EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { isCollectible } from '../content/collectible';
import { EHexActionType } from '../enums/hex-action-type';
import type { IInventoryDraft } from '../inventory/apply-stock';
import { pickupStack } from '../loot/pickup-stack';
import { isTokenType, mintBaseToken, tokenSourceIdOf } from '../tokens/game-tokens';
import type { ItemToken } from '../tokens/token-schema';
import { refuse } from '../world/change-board';
import { croupierOf } from '../world/game-boards';
import { worldDropContext, type ServerWorld } from '../world/server-world';
import type { GateTarget } from '../world/travel-types';
import type { WorldOutcome, WorldRun } from '../world/world-commands';
import { withActionPaid } from './action-price';

function amountOf(token: THexobject): number {
  if (token.quantity !== undefined) return token.quantity;
  return token.groupType === EHexobjectGroup.LOOT ? (token.loot.amount ?? 1) : 1;
}

function itemTokenOf(world: ServerWorld, held: THexobject): ItemToken | undefined {
  const { id, hexobjectKey, token } = held;
  if (token || !isTokenType(hexobjectKey)) return token;
  const source = {
    seed: world.worldSeed,
    sourceId: tokenSourceIdOf('grant', world.map.id, id),
    dropContext: worldDropContext(world),
  };
  return mintBaseToken(source, hexobjectKey, 0);
}

function putInBag(run: WorldRun, token: THexobject): WorldOutcome {
  const { world, progress, inventory } = run;
  const bag: IInventoryDraft = { current: inventory, events: [] };
  const stack = {
    itemKey: token.hexobjectKey,
    amount: amountOf(token),
    token: itemTokenOf(world, token),
  };
  const picked = pickupStack({ stacks: [stack], isTarget: () => true, adjacent: true, bag });
  if (!picked.ok) return refuse(picked.reason);
  croupierOf(world.map).removeToken(world.map, token.id);
  return {
    ok: true,
    world,
    progress,
    inventory: bag.current ?? inventory,
    events: bag.events,
    effects: [],
  };
}

export function takeTarget(run: WorldRun, { token }: GateTarget): WorldOutcome {
  if (!isCollectible(token)) return refuse('NOT_AN_ITEM');
  const charge = { token, action: EHexActionType.TAKE, reason: 'action', ref: token.id } as const;
  return withActionPaid(run, charge, (paidRun) => putInBag(paidRun, token));
}
