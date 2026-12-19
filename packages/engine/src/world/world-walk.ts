import type { ProgressState } from '../aggregates/progress-state';
import { cellAt, cellIndexOf, seenByHero } from '../boards/board-queries';
import type { DomainEvent } from '../commands/types';
import { coordinateKey } from '../utils/hex-utils';
import { findShortestPath } from '../hero-movement/pathfinding-service';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { revealedCellsOf, type BoardView } from './client-projection';
import { heroCellOf } from './hero-presence';
import { hiddenCellsOf } from './hero-sight-reveal';
import type { WorldEffect } from './server-ports';
import type { WorldWalk } from './server-world';
import { boardCellsWithTokens } from './token-commands';
import { stepWorld, worldBattleOpen, type WorldOutcome, type WorldRun } from './world-commands';

type StepArrival = Extract<WorldOutcome, { ok: true }>;

export interface WalkContext {
  view: BoardView;
  completeStep: (before: ProgressState, step: StepArrival) => StepArrival;
}

type WalkFailure = Extract<WorldOutcome, { ok: false }>;
type PreWalkRefusal = WalkFailure & { kind: 'preWalkRefusal' };
type FirstStepRefusal = WalkFailure & { kind: 'firstStepRefusal'; at: IHexCoordinates };
export type WalkOutcome =
  (StepArrival & { kind: 'walk'; walk: WorldWalk }) | PreWalkRefusal | FirstStepRefusal;

function refuseWalk(code: string): PreWalkRefusal {
  return { kind: 'preWalkRefusal', ok: false, code, events: [], effects: [] };
}

export function walkWorld(
  run: WorldRun,
  target: IHexCoordinates,
  context: WalkContext,
): WalkOutcome {
  if (worldBattleOpen(run.world)) return refuseWalk('BATTLE_OPEN');
  const start = heroCellOf(run.world);
  if (!start) return refuseWalk('NO_POSITION');
  if (coordinateKey(start) === coordinateKey(target)) return walkRoute(run, [], context, stepWorld);
  const board = boardCellsWithTokens(run.world.map);
  const cells = cellIndexOf(board);
  const destination = cellAt(cells, target);
  if (!destination) return refuseWalk('NO_ROUTE');
  if (!seenByHero(destination)) return refuseWalk('TARGET_HIDDEN');
  const route = findShortestPath(board, start, target);
  if (!route) return refuseWalk('NO_ROUTE');
  return walkRoute(run, route.slice(1), context, stepWorld);
}

export function walkRoute(
  run: WorldRun,
  route: readonly IHexCoordinates[],
  { view, completeStep }: WalkContext,
  stepAt: (run: WorldRun, target: IHexCoordinates) => WorldOutcome,
): WalkOutcome {
  const target = route.at(-1) ?? heroCellOf(run.world);
  const connector = target && run.world.map.tileAt(target)?.exit;
  if (!route.length && !connector) return refuseWalk('INVALID_TARGET');
  const steps: WorldWalk['steps'] = [];
  const events: DomainEvent[] = [];
  const effects: WorldEffect[] = [];
  let current = run;
  const finish = (walk: WorldWalk): WalkOutcome => ({
    kind: 'walk',
    ok: true,
    world: current.world,
    progress: current.progress,
    inventory: current.inventory,
    events,
    effects,
    walk,
  });
  for (const coordinates of route) {
    const hidden = hiddenCellsOf(current.world.map);
    const result = stepAt(current, coordinates);
    const attempted = { ...coordinates };
    if (!result.ok) {
      return steps.length
        ? finish({ steps, stopReason: 'STEP_REFUSED', code: result.code, at: attempted })
        : {
            kind: 'firstStepRefusal',
            ok: false,
            code: result.code,
            events: result.events,
            effects: [],
            at: attempted,
          };
    }
    const step = completeStep(current.progress, result);
    current = { ...current, ...step };
    steps.push({ coordinates: attempted, revealed: revealedCellsOf(step.world, hidden, view) });
    events.push(...step.events);
    effects.push(...step.effects);
    if (worldBattleOpen(step.world)) return finish({ steps, stopReason: 'AMBUSH' });
  }
  return finish({ steps, stopReason: connector ? 'MAP_CONNECTOR' : 'TARGET_REACHED' });
}
