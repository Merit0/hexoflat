import type { ProgressState } from '../aggregates/progress-state';
import { coordinateKey } from '../utils/hex-utils';
import { effortChallengeView, type EffortChallengeView } from './effort-state';

export function projectEffortChallenge(
  progress: Pick<ProgressState, 'effort' | 'presence' | 'knowledge'>,
): EffortChallengeView | null {
  const { presence, knowledge } = progress;
  const open = progress.effort?.open;
  if (!open || !presence || knowledge.current > 0) return null;
  if (open.mapId !== presence.mapId) return null;
  if (coordinateKey(open.from) !== coordinateKey(presence.coordinates)) return null;
  return effortChallengeView(open);
}
