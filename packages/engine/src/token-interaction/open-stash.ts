import { EChestType, EHexobjectGroup, type THexobject } from '../abstraction/hexobject-abstraction';
import { EHexActionType } from '../enums/hex-action-type';
import { refuse } from '../world/change-board';
import type { GateTarget } from '../world/travel-types';
import type { WorldOutcome, WorldRun } from '../world/world-commands';
import { withActionPaid } from './action-price';

function isStash(token: THexobject): boolean {
  return (
    token.groupType === EHexobjectGroup.CONSTRUCTION &&
    token.construction.chestType === EChestType.STASH
  );
}

export function openStash(run: WorldRun, { token }: GateTarget): WorldOutcome {
  if (!isStash(token)) return refuse('INVALID_ACTION');
  const charge = { token, action: EHexActionType.OPEN, reason: 'action', ref: token.id } as const;
  return withActionPaid(run, charge, ({ world, progress, inventory, heroId }) => ({
    ok: true,
    world,
    progress,
    inventory,
    events: [{ type: 'STASH_OPENED', payload: { heroId, tokenId: token.id } }],
    effects: [],
  }));
}
