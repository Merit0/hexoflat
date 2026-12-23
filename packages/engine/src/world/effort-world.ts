import { serverKnowledgeContext } from '../aggregates/execute-progress-command';
import type { ProgressState } from '../aggregates/progress-state';
import type { EffortChallenge, EffortState } from '../effort/effort-state';
import { issueEffortChallenge } from '../effort/issue-challenge';
import type { HeroState } from '../hero-movement/hero-state';
import { willZoneCharges } from '../knowledge/will-zone';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import { heroMayStep } from './hero-presence';
import {
  heroOf,
  presenceAt,
  refuse,
  stepRefusal,
  stepWithPayment,
  worldBattleOpen,
  type WorldOutcome,
  type WorldRun,
} from './world-commands';
import { walkRoute, type WalkContext, type WalkOutcome } from './world-walk';

export const EFFORT_REFUSALS = [
  'BATTLE_OPEN',
  'TOOL_IN_RING',
  'NO_POSITION',
  'IN_CAMPING',
  'WILL_NOT_EMPTY',
  'INVALID_STEP',
  'BLOCKED',
  'EFFORT_CHALLENGE_NOT_FOUND',
] as const;
export type TEffortRefusal = (typeof EFFORT_REFUSALS)[number];
type EffortAnswer = WalkOutcome | (WorldOutcome & { kind: 'withoutWalk' });

function refuseEffort(heroId: string, reason: TEffortRefusal): WorldOutcome {
  return refuse(reason, [{ type: 'EFFORT_STEP_REJECTED', payload: { heroId, reason } }]);
}

function effortHero(run: WorldRun): HeroState | TEffortRefusal {
  if (worldBattleOpen(run.world)) return 'BATTLE_OPEN';
  if (!heroMayStep(run.world)) return 'TOOL_IN_RING';
  const hero = heroOf(run);
  if (!hero) return 'NO_POSITION';
  if (!willZoneCharges(serverKnowledgeContext(presenceAt(run.world, hero)))) return 'IN_CAMPING';
  return run.progress.knowledge.current > 0 ? 'WILL_NOT_EMPTY' : hero;
}

function issue(run: WorldRun, hero: HeroState, target: IHexCoordinates): WorldOutcome {
  const { world, inventory, heroId } = run;
  const progress: ProgressState = structuredClone(run.progress);
  const { effort, events } = issueEffortChallenge(progress.effort, {
    heroId,
    secret: world.worldSeed,
    mapId: world.map.id,
    from: hero.coordinates,
    target,
    history: progress.knowledge.history,
  });
  progress.effort = effort;
  progress.presence = presenceAt(world, hero);
  return { ok: true, world, progress, inventory, events, effects: [] };
}

export function requestEffortStep(run: WorldRun, target: IHexCoordinates): WorldOutcome {
  const hero = effortHero(run);
  if (typeof hero === 'string') return refuseEffort(run.heroId, hero);
  const blocked = stepRefusal(run.world, hero, target);
  return blocked ? refuseEffort(run.heroId, blocked) : issue(run, hero, target);
}

function standingChallenge(
  run: WorldRun,
  hero: HeroState,
  challengeId: string,
): EffortChallenge | null {
  const open = run.progress.effort?.open;
  if (!open || open.challengeId !== challengeId || open.mapId !== run.world.map.id) return null;
  return coordinateKey(open.from) === coordinateKey(hero.coordinates) ? open : null;
}

function answeredWrong(run: WorldRun, hero: HeroState, open: EffortChallenge): WorldOutcome {
  const next = issue(run, hero, open.target);
  const payload = { heroId: run.heroId, challengeId: open.challengeId };
  return { ...next, events: [{ type: 'EFFORT_ANSWER_WRONG', payload }, ...next.events] };
}

export function answerEffortStep(
  run: WorldRun,
  input: { challengeId: string; answer: number },
  context: WalkContext,
): EffortAnswer {
  const hero = effortHero(run);
  if (typeof hero === 'string') return { kind: 'withoutWalk', ...refuseEffort(run.heroId, hero) };
  const open = standingChallenge(run, hero, input.challengeId);
  if (!open) {
    return { kind: 'withoutWalk', ...refuseEffort(run.heroId, 'EFFORT_CHALLENGE_NOT_FOUND') };
  }
  if (input.answer !== open.answer) {
    const blocked = stepRefusal(run.world, hero, open.target);
    const outcome = blocked ? refuseEffort(run.heroId, blocked) : answeredWrong(run, hero, open);
    return { kind: 'withoutWalk', ...outcome };
  }
  return walkRoute(run, [open.target], context, (current, coordinates) => {
    const step = stepWithPayment(current, hero, coordinates, (progress) => {
      progress.effort = { ...(progress.effort as EffortState), open: null };
      progress.steps += 1;
      return { ok: true, progress, events: [] };
    });
    if (!step.ok && (step.code === 'INVALID_STEP' || step.code === 'BLOCKED'))
      return refuseEffort(current.heroId, step.code);
    return step;
  });
}
