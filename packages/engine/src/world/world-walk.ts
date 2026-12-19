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

export type WalkOutcome = WorldOutcome & { kind: 'walk'; walk: WorldWalk };

type WalkStop =
  | Omit<Extract<WorldWalk, { code: string }>, 'steps'>
  | Omit<Exclude<WorldWalk, { code: string }>, 'steps'>;

function refusedStep(code: string, events: DomainEvent[] = []): WalkOutcome {
  return {
    kind: 'walk',
    ok: false,
    code,
    events,
    effects: [],
    walk: { steps: [], stopReason: 'STEP_REFUSED', code },
  };
}

export function walkWorld(
  run: WorldRun,
  target: IHexCoordinates,
  context: WalkContext,
): WalkOutcome {
  if (worldBattleOpen(run.world)) return refusedStep('BATTLE_OPEN');
  const start = heroCellOf(run.world);
  if (!start) return refusedStep('NO_POSITION');
  if (coordinateKey(start) === coordinateKey(target)) {
    if (!run.world.map.tileAt(start)?.exit) return refusedStep('INVALID_TARGET');
    const { world, progress, inventory } = run;
    return {
      kind: 'walk',
      ok: true,
      world,
      progress,
      inventory,
      events: [],
      effects: [],
      walk: { steps: [], stopReason: 'MAP_CONNECTOR' },
    };
  }
  const board = boardCellsWithTokens(run.world.map);
  const cells = cellIndexOf(board);
  const destination = cellAt(cells, target);
  if (!destination) return refusedStep('NO_ROUTE');
  if (!seenByHero(destination)) return refusedStep('TARGET_HIDDEN');
  const route = findShortestPath(board, start, target);
  if (!route) return refusedStep('NO_ROUTE');
  return walkRoute(run, route.slice(1), context, stepWorld);
}

export function walkRoute(
  run: WorldRun,
  route: readonly IHexCoordinates[],
  { view, completeStep }: WalkContext,
  stepAt: (run: WorldRun, target: IHexCoordinates) => WorldOutcome,
): WalkOutcome {
  const target = route.at(-1);
  const connector = target && run.world.map.tileAt(target)?.exit;
  const steps: WorldWalk['steps'] = [];
  const events: DomainEvent[] = [];
  const effects: WorldEffect[] = [];
  let current = run;
  const finish = (stop: WalkStop): WalkOutcome => ({
    kind: 'walk',
    ok: true,
    world: current.world,
    progress: current.progress,
    inventory: current.inventory,
    events,
    effects,
    walk: { steps, ...stop },
  });
  for (const coordinates of route) {
    const hidden = hiddenCellsOf(current.world.map);
    const result = stepAt(current, coordinates);
    if (!result.ok) {
      return steps.length
        ? finish({ stopReason: 'STEP_REFUSED', code: result.code })
        : refusedStep(result.code, result.events);
    }
    const step = completeStep(current.progress, result);
    current = { ...current, ...step };
    steps.push({ coordinates, revealed: revealedCellsOf(step.world, hidden, view) });
    events.push(...step.events);
    effects.push(...step.effects);
    if (worldBattleOpen(step.world)) return finish({ stopReason: 'AMBUSH' });
  }
  return finish({ stopReason: connector ? 'MAP_CONNECTOR' : 'TARGET_REACHED' });
}
