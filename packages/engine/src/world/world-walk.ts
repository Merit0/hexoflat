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

type WalkStop =
  | Omit<Extract<WorldWalk, { code: string }>, 'steps'>
  | Omit<Exclude<WorldWalk, { code: string }>, 'steps'>;

function refusedStep(code: string, events: DomainEvent[] = []) {
  return {
    ok: false as const,
    code,
    events,
    effects: [],
    walk: { steps: [], stopReason: 'STEP_REFUSED' as const, code },
  };
}

export function walkWorld(
  run: WorldRun,
  target: IHexCoordinates,
  view: BoardView,
  completeStep: (before: ProgressState, step: StepArrival) => StepArrival,
): WorldOutcome & { walk?: WorldWalk } {
  if (worldBattleOpen(run.world)) return refusedStep('BATTLE_OPEN');
  const start = heroCellOf(run.world);
  if (!start) return refusedStep('NO_POSITION');
  if (coordinateKey(start) === coordinateKey(target)) return refusedStep('INVALID_TARGET');
  const board = boardCellsWithTokens(run.world.map);
  const cells = cellIndexOf(board);
  const destination = cellAt(cells, target);
  if (!destination) return refusedStep('NO_ROUTE');
  if (!seenByHero(destination)) return refusedStep('TARGET_HIDDEN');
  const route = findShortestPath(board, start, target);
  if (!route) return refusedStep('NO_ROUTE');

  const steps: WorldWalk['steps'] = [];
  const events: DomainEvent[] = [];
  const effects: WorldEffect[] = [];
  let current = run;
  const finish = (stop: WalkStop) => ({
    ok: true as const,
    world: current.world,
    progress: current.progress,
    inventory: current.inventory,
    events,
    effects,
    walk: { steps, ...stop },
  });
  for (const coordinates of route.slice(1)) {
    const hidden = hiddenCellsOf(current.world.map);
    const result = stepWorld(current, coordinates);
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
  return finish({ stopReason: destination.exit ? 'MAP_CONNECTOR' : 'TARGET_REACHED' });
}
