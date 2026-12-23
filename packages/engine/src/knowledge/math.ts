import { createSeededRandom } from '../utils/random-seeded';
import type { RandomNumberGenerator } from '../utils/random';
import { willZoneCharges, type WillZoneContext } from './will-zone';

/** Candidate balance; deliberately separate from progression and equipment. */
export const KNOWLEDGE_RULES = {
  startingWill: 50,
  capacity: 50,
  maxCapacity: 500,
  hallAnswerReward: 1,
  hallFastReward: 2,
  hallFastAnswerMs: 4000,
  hallRecentFacts: 8,
  worldStepCost: 1,
} as const;

export interface MathQuestion {
  id: string;
  operation: 'multiply' | 'divide';
  lhs: number;
  rhs: number;
  answer: number;
  options: number[];
  factKey: string;
}

function shuffle<T>(items: T[], rng: RandomNumberGenerator): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function factPool(operation: MathQuestion['operation']): Omit<MathQuestion, 'id' | 'options'>[] {
  const pool: Omit<MathQuestion, 'id' | 'options'>[] = [];
  for (let a = 2; a <= 9; a++) {
    for (let b = 2; b <= 9; b++) {
      if (operation === 'multiply' && b < a) continue;
      const lhs = operation === 'multiply' ? a : a * b;
      const answer = operation === 'multiply' ? a * b : b;
      pool.push({
        operation,
        lhs,
        rhs: a === lhs ? b : a,
        answer,
        factKey: `${operation}:${lhs}:${operation === 'multiply' ? b : a}`,
      });
    }
  }
  return pool;
}

function choices(answer: number, rhs: number, rng: RandomNumberGenerator): number[] {
  const candidates = shuffle(
    [
      ...new Set([answer - rhs, answer + rhs, answer - 1, answer + 1, answer + 2, answer + 3]),
    ].filter((n) => n > 0 && n !== answer),
    rng,
  );
  return shuffle([answer, ...candidates.slice(0, 3)], rng);
}

export function hallAward(elapsedMs: number | undefined): number {
  return elapsedMs !== undefined && elapsedMs <= KNOWLEDGE_RULES.hallFastAnswerMs
    ? KNOWLEDGE_RULES.hallFastReward
    : KNOWLEDGE_RULES.hallAnswerReward;
}

export function generateHallQuestion(
  seed: string,
  index: number,
  history: Record<string, boolean[]>,
  recent: readonly string[],
): MathQuestion {
  const rng = createSeededRandom({ seed: `${seed}:${index}`, counter: 0 });
  const pool = [...factPool('multiply'), ...factPool('divide')].filter(
    (fact) => !recent.includes(fact.factKey),
  );
  const fact = pool
    .map((candidate) => {
      const previous = history[candidate.factKey] ?? [];
      const weight =
        1 + (previous.length ? previous.filter((correct) => !correct).length / previous.length : 0);
      return { candidate, priority: -Math.log(Math.max(Number.EPSILON, rng())) / weight };
    })
    .sort((a, b) => a.priority - b.priority)[0].candidate;
  return { ...fact, id: `${seed}:${index}`, options: choices(fact.answer, fact.rhs, rng) };
}

export interface WillCapacityModifier {
  source: string;
  additionalCapacity: number;
}

export function effectiveWillCapacity(
  base: number,
  modifiers: readonly WillCapacityModifier[] = [],
): number {
  if (
    !Number.isInteger(base) ||
    base < 1 ||
    modifiers.some((m) => !Number.isInteger(m.additionalCapacity) || m.additionalCapacity < 0)
  )
    throw new Error('Invalid Will capacity');
  return base + modifiers.reduce((sum, modifier) => sum + modifier.additionalCapacity, 0);
}

export function willCapacityOf(modifiers: readonly WillCapacityModifier[] = []): number {
  return Math.min(
    KNOWLEDGE_RULES.maxCapacity,
    effectiveWillCapacity(KNOWLEDGE_RULES.capacity, modifiers),
  );
}

export interface StepWillContext {
  paidSteps: number;
  stepFreeEvery: number;
}

export function stepCost(ctx: WillZoneContext, step?: StepWillContext): number {
  if (!willZoneCharges(ctx)) return 0;
  if (step && step.stepFreeEvery > 0 && (step.paidSteps + 1) % step.stepFreeEvery === 0) return 0;
  return KNOWLEDGE_RULES.worldStepCost;
}

export function stepWillContext(
  { paidSteps }: Pick<StepWillContext, 'paidSteps'>,
  { stepFreeEvery }: Pick<StepWillContext, 'stepFreeEvery'>,
): StepWillContext {
  return { paidSteps, stepFreeEvery };
}

export function costOfStep(ctx: WillZoneContext, index: number, step?: StepWillContext): number {
  return stepCost(ctx, step && { ...step, paidSteps: step.paidSteps + index });
}

export function travelStepBudget(
  steps: number,
  currentWill: number,
  ctx: WillZoneContext,
  step?: StepWillContext,
): number {
  if (!willZoneCharges(ctx)) return steps;
  let remaining = currentWill;
  for (let index = 0; index < steps; index += 1) {
    const cost = costOfStep(ctx, index, step);
    if (cost > remaining) return index;
    remaining -= cost;
  }
  return steps;
}
