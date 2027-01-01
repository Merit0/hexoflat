import type { TransitionArrival, TransitionContract } from '../content/transition-contract';
import type { DelvesState } from '../delves/delve-record';
import { upwardCommandAt } from '../delves/delve-commands';
import { transitionContractOf } from '../map/transition-contract-of';
import { BoardCatalogueError } from '../boards/board-catalogue-error';
import {
  LOCATION_DIMENSIONS,
  boardRoleOf,
  isDelveLocation,
  locationRow,
  type LocationKey,
  type SurfaceLocationKey,
} from '../registry/location-key';
import { assertNever } from '../utils/assert-never';
import { assertTransitionContracts } from '../content/boards/validate-transitions';
import type { THexobject } from '../abstraction/hexobject-abstraction';

assertTransitionContracts();

export type VisitCommand =
  'ENTER_DELVE' | 'DESCEND_DELVE' | 'ASCEND_DELVE' | 'LEAVE_DELVE' | 'EXIT_BOSS_DELVE';

export type TransitionSource =
  { kind: 'BOARD'; board: SurfaceLocationKey } | { kind: 'VISIT'; command: VisitCommand };

export interface TransitionContext {
  locationKey: LocationKey;
  mapId: string;
  delves: DelvesState | undefined;
}

export interface AllowedTransition {
  ok: true;
  contract: TransitionContract;
  source: TransitionSource;
  arrival: TransitionArrival;
}

export type ResolvedTransition =
  AllowedTransition | { ok: false; code: 'NOT_A_GATE' | 'DIMENSION_RELATION_FORBIDDEN' };

export function staticTransitionBoard(key: string): SurfaceLocationKey {
  locationRow(key);
  if (isDelveLocation(key))
    throw new BoardCatalogueError('TRANSITION_UNKNOWN_TARGET', `"${key}" is built only by a delve`);
  return key as SurfaceLocationKey;
}

function visit(command: VisitCommand) {
  return { source: { kind: 'VISIT', command }, arrival: 'VISIT' } as const;
}

function board(key: string) {
  return {
    source: { kind: 'BOARD', board: staticTransitionBoard(key) },
    arrival: 'RETURN_GATE',
  } as const;
}

function targetOf(
  { to }: TransitionContract,
  ctx: TransitionContext,
): { source: TransitionSource; arrival: TransitionArrival } {
  switch (to.source) {
    case 'BOARD':
      return board(to.board);
    case 'DELVE':
      return visit('ENTER_DELVE');
    case 'LEVEL_DOWN':
      return visit('DESCEND_DELVE');
    case 'LEVEL_UP': {
      const command = upwardCommandAt(ctx.delves, ctx.mapId);
      return command ? visit(command) : board(to.orphanBoard);
    }
    case 'VISIT_EXIT':
      return visit('EXIT_BOSS_DELVE');
    default:
      return assertNever(to);
  }
}

export function transitionOriginRefusal(
  { from }: TransitionContract,
  locationKey: LocationKey,
): 'DIMENSION_RELATION_FORBIDDEN' | null {
  const role = boardRoleOf(locationKey);
  return role && from.includes(role) ? null : 'DIMENSION_RELATION_FORBIDDEN';
}

export function resolveTransition(
  gate: THexobject | null,
  ctx: TransitionContext,
): ResolvedTransition {
  const contract = transitionContractOf(gate);
  if (!contract) return { ok: false, code: 'NOT_A_GATE' };
  const forbidden = transitionOriginRefusal(contract, ctx.locationKey);
  if (forbidden) return { ok: false, code: forbidden };
  return { ok: true, contract, ...targetOf(contract, ctx) };
}

export function transitionCrossingRefusal(
  contract: TransitionContract,
  from: LocationKey,
  to: LocationKey,
): 'DIMENSION_RELATION_FORBIDDEN' | null {
  if (contract.crossesDimension || LOCATION_DIMENSIONS[from] === LOCATION_DIMENSIONS[to])
    return null;
  return 'DIMENSION_RELATION_FORBIDDEN';
}
