import type { ProgressState } from '../aggregates/progress-state';
import { cellAt, cellIndexOf } from '../boards/board-queries';
import type { ExploredCells } from './cell-entry';
import type { DomainEvent } from '../commands/types';
import { coordinateKey } from '../utils/hex-utils';
import { heroPathTo, shortestPathTree } from '../hero-movement/pathfinding-service';
import { serverKnowledgeContext } from '../aggregates/execute-progress-command';
import { costOfStep, stepWillContext, type StepWillContext } from '../knowledge/math';
import type { WillZoneContext } from '../knowledge/will-zone';
import { resolveHeroStats } from '../tokens/equipment/hero-stats';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { revealedCellsOf, type BoardView } from './client-projection';
import { heroCellOf, heroMayStep } from './hero-presence';
import { explorerOf } from './game-boards';
import type { WorldEffect } from './server-ports';
import type { ServerWorld, WorldReach, WorldWalk } from './server-world';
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

type WalkingOrigin =
  { ok: true; at: IHexCoordinates } | { ok: false; code: 'BATTLE_OPEN' | 'NO_POSITION' };

function walkingOrigin(world: ServerWorld): WalkingOrigin {
  if (worldBattleOpen(world)) return { ok: false, code: 'BATTLE_OPEN' };
  const at = heroCellOf(world);
  return at ? { ok: true, at } : { ok: false, code: 'NO_POSITION' };
}

export class UnexploredHeroCellError extends Error {
  readonly code = 'UNEXPLORED_HERO_CELL';

  constructor(at: IHexCoordinates) {
    super(`Cannot plan reach from unexplored hero cell ${coordinateKey(at)}`);
  }
}

export function walkWorld(
  run: WorldRun,
  target: IHexCoordinates,
  context: WalkContext,
): WalkOutcome {
  const origin = walkingOrigin(run.world);
  if (!origin.ok) return refuseWalk(origin.code);
  const { at: start } = origin;
  if (coordinateKey(start) === coordinateKey(target)) return walkRoute(run, [], context, stepWorld);
  const board = boardCellsWithTokens(run.world.map);
  const cells = cellIndexOf(board);
  const destination = cellAt(cells, target);
  if (!destination) return refuseWalk('NO_ROUTE');
  if (!board.isExplored(destination)) return refuseWalk('TARGET_HIDDEN');
  const route = heroPathTo(shortestPathTree(board, cells, start).get(coordinateKey(target)));
  if (!route) return refuseWalk('NO_ROUTE');
  return walkRoute(run, route.slice(1), context, stepWorld);
}

export function reachFrom(
  board: ExploredCells,
  from: IHexCoordinates,
  mover: { zone: WillZoneContext; step: StepWillContext },
): WorldReach {
  const cells = cellIndexOf(board);
  const origin = cellAt(cells, from);
  if (!origin || !board.isExplored(origin)) throw new UnexploredHeroCellError(from);

  const costs = [0];
  const reach: WorldReach = [];
  for (const { at, steps, parent } of shortestPathTree(board, cells, from).values()) {
    if (!parent) continue;
    if (steps === costs.length) {
      costs.push(costs[steps - 1] + costOfStep(mover.zone, steps - 1, mover.step));
    }
    reach.push({ at: { ...at }, via: { ...parent.at }, steps, cost: costs[steps] });
  }
  return reach;
}

export function worldReachOf(
  world: ServerWorld,
  { progress, inventory }: Pick<WorldRun, 'progress' | 'inventory'>,
): WorldReach {
  const origin = walkingOrigin(world);
  if (!origin.ok || !heroMayStep(world)) return [];
  const { at: from } = origin;
  const zone = serverKnowledgeContext({
    coordinates: from,
    mapId: world.map.id,
    locationKey: world.locationKey,
  });
  const step = stepWillContext(progress, resolveHeroStats(Object.values(inventory.equip)));
  return reachFrom(boardCellsWithTokens(world.map), from, { zone, step });
}

export function walkRoute(
  run: WorldRun,
  route: readonly IHexCoordinates[],
  { view, completeStep }: WalkContext,
  stepAt: (run: WorldRun, target: IHexCoordinates) => WorldOutcome,
): WalkOutcome {
  const target = route.at(-1) ?? heroCellOf(run.world);
  const connector = target && run.world.map.tileAt(target)?.mapConnector;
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
    const { revealCount } = explorerOf(current.world.map);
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
    steps.push({
      coordinates: attempted,
      revealed: revealedCellsOf(
        step.world,
        explorerOf(step.world.map).cellsSince(revealCount),
        view,
      ),
    });
    events.push(...step.events);
    effects.push(...step.effects);
    if (worldBattleOpen(step.world)) return finish({ steps, stopReason: 'AMBUSH' });
  }
  return finish({ steps, stopReason: connector ? 'MAP_CONNECTOR' : 'TARGET_REACHED' });
}
