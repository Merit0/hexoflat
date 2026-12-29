import type { TBackOutcome } from '../abstraction/hexobject-abstraction';
import { serverKnowledgeContext } from '../aggregates/execute-progress-command';
import type { DomainEvent } from '../commands/types';
import type { ToolAction } from '../enums/hex-action-type';
import { willZoneCharges } from '../knowledge/will-zone';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { outcomeOf } from '../world/back-outcome';
import { presenceOn } from '../world/board-arrival';
import { refuse } from '../world/change-board';
import { croupierOf } from '../world/game-boards';
import { flipToken } from '../world/token-flip';
import type { GateTarget } from '../world/travel-types';
import type { WorldOutcome, WorldRun } from '../world/world-commands';
import { withActionPaid } from './action-price';

export type ResourceHarvested = DomainEvent<
  'RESOURCE_HARVESTED',
  {
    heroId: string;
    action: ToolAction;
    tokenId: string;
    hexobjectKey: THexobjectKey;
    at: IHexCoordinates;
    outcome: TBackOutcome;
  }
>;

function turnOver(run: WorldRun, { token, cell }: GateTarget, action: ToolAction): WorldOutcome {
  // WorldRun, GateTarget,
  const { world, progress, inventory, heroId } = run;
  const { map, worldSeed } = world;
  const { id: tokenId, hexobjectKey } = token;
  const outcome = outcomeOf(token, worldSeed);
  if (!outcome) return refuse('TOKEN_SINGLE_SIDED');
  const flip = flipToken(map, tokenId, worldSeed);
  if (flip.kind === 'REFUSED') return refuse(flip.code);
  if (outcome.type === 'EMPTY') croupierOf(map).removeToken(map, tokenId);
  const at = { ...cell.coordinates };
  const harvested: ResourceHarvested = {
    type: 'RESOURCE_HARVESTED',
    payload: { heroId, action, tokenId, hexobjectKey, at, outcome: { ...outcome } },
  };
  return { ok: true, world, progress, inventory, events: [harvested], effects: [] };
}

export function harvestTarget(run: WorldRun, target: GateTarget, action: ToolAction): WorldOutcome {
  const harvest = (paidRun: WorldRun) => turnOver(paidRun, target, action);
  if (!willZoneCharges(serverKnowledgeContext(presenceOn(run.world)))) return harvest(run);
  const { token } = target;
  return withActionPaid(run, { token, action, reason: 'action', ref: token.id }, harvest);
}
