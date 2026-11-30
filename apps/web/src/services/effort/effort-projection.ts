import { shallowRef } from 'vue';
import type { EffortChallengeView } from '@hexoflat/engine/effort/effort-state';

export const effortChallenge = shallowRef<EffortChallengeView | null>(null);

export interface EffortProgressProjection {
  effortChallenge?: EffortChallengeView;
}

export function applyEffortProjection(progress: EffortProgressProjection): void {
  effortChallenge.value = progress.effortChallenge ?? null;
}
