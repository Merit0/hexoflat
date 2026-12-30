import { expect } from 'vitest';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { FREE, idsAt, put } from '../world/drawn-token-test-setup';
import type { ServerWorld } from '../world/server-world';
import type { WorldOutcome, WorldRun } from '../world/world-commands';
import { besideCell, stateOf } from './back-face-test-setup';

export const BESIDE = '3:4';

export function pile(kind: THexobjectKey, count = 1): { world: ServerWorld; ids: string[] } {
  const world = besideCell(FREE, BESIDE);
  put(world, FREE, kind, count);
  return { world, ids: idsAt(world, FREE) };
}

export function applied(outcome: WorldOutcome): Extract<WorldOutcome, { ok: true }> {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome;
}

export const after = (run: WorldRun, outcome: WorldOutcome): WorldRun => ({
  ...run,
  ...applied(outcome),
});
export const willOf = ({ progress }: Pick<WorldRun, 'progress'>) => progress.knowledge.current;

export function expectRefused(run: WorldRun, act: () => WorldOutcome, code: string): void {
  const before = stateOf(run);
  expect(act()).toMatchObject({ ok: false, code });
  expect(stateOf(run)).toEqual(before);
}
