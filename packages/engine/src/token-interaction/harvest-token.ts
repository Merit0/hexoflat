import type { TBackOutcome } from '../abstraction/hexobject-abstraction';
import type { DomainEvent } from '../commands/types';
import type { EDimension } from '../dimensions/dimensions';
import type { ToolAction } from '../enums/hex-action-type';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { LOCATION_DIMENSIONS } from '../registry/location-key';
import { outcomeOf } from '../world/back-outcome';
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
    dimension: EDimension;
  }
>;

function turnOver(run: WorldRun, { token, cell }: GateTarget, action: ToolAction): WorldOutcome {
  const { world, progress, inventory, heroId } = run;
  const { map, worldSeed, locationKey } = world;
  const { id: tokenId, hexobjectKey } = token;
  const outcome = outcomeOf(token, worldSeed);
  if (!outcome) return refuse('TOKEN_SINGLE_SIDED');
  const flip = flipToken(map, tokenId, worldSeed);
  if (flip.kind === 'REFUSED') return refuse(flip.code);
  if (outcome.type === 'EMPTY') croupierOf(map).removeToken(map, tokenId);
  const at = { ...cell.coordinates };
  const harvested: ResourceHarvested = {
    type: 'RESOURCE_HARVESTED',
    payload: {
      heroId,
      action,
      tokenId,
      hexobjectKey,
      at,
      outcome: { ...outcome },
      dimension: LOCATION_DIMENSIONS[locationKey],
    },
  };
  return { ok: true, world, progress, inventory, events: [harvested], effects: [] };
}

export function harvestTarget(run: WorldRun, target: GateTarget, action: ToolAction): WorldOutcome {
  const { token } = target;
  return withActionPaid(run, { token, action, reason: 'action', ref: token.id }, (paidRun) =>
    turnOver(paidRun, target, action),
  );
}
