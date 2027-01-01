import type { DomainEvent } from '../commands/types';
import type { HexTileModel } from '../map/models/hex-tile-model';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { EHexActionType } from '../enums/hex-action-type';
import { asSquad, squadsSeeing } from './squad-state';
import {
  attackSquad,
  refuse,
  requestBattle,
  scoutSquad,
  type Outcome,
  type SquadWorld,
} from './squad-actions';
import { behaviorOn } from '../world/token-commands';

const SQUAD_ACTIONS = new Set<EHexActionType>([EHexActionType.ATTACK, EHexActionType.SCOUT]);

export function isSquadAction(actionType: EHexActionType): boolean {
  return SQUAD_ACTIONS.has(actionType);
}

export type SquadStart =
  | { ok: true; endsAt: number; events: DomainEvent[] }
  | { ok: false; message: string; reason: string };

export function startSquadAction(
  world: SquadWorld,
  tile: HexTileModel,
  input: { heroId: string; actionType: EHexActionType; now: number },
): SquadStart {
  const squad = asSquad(behaviorOn(world.map, tile));
  const outcome = squad
    ? runSquadAction(world, input.actionType, { ...input, atMs: input.now, squadId: squad.id })
    : refuse('UNKNOWN_SQUAD');
  if (!outcome.ok) return { ok: false, message: outcome.reason, reason: outcome.reason };
  return { ok: true, endsAt: input.now, events: outcome.events };
}

function runSquadAction(
  world: SquadWorld,
  actionType: EHexActionType,
  input: { heroId: string; atMs: number; squadId: string },
): Outcome {
  if (actionType === EHexActionType.SCOUT) return scoutSquad(world, input);
  return attackSquad(world, input);
}

export function ambushStop(world: SquadWorld, path: IHexCoordinates[]): number {
  if (world.engagement) return -1;
  return path.findIndex((coord, index) => index > 0 && squadsSeeing(world.map, coord).length > 0);
}

export function ambushAt(world: SquadWorld, heroId: string): DomainEvent[] {
  const hero = world.heroes[heroId];
  if (!hero) return [];
  const [first, ...others] = squadsSeeing(world.map, hero.coordinates);
  return first ? requestBattle(world, [first, ...others], hero, true) : [];
}
