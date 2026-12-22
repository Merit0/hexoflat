import { deriveStream, type SeededRandom } from '../utils/random-seeded';

export interface PieceStep {
  readonly stage: string;
  readonly kind: string;
  readonly occurrence: number;
  readonly streamId?: string;
}

export function pieceStreamLabel(stage: string, kind: string, occurrence: number): string {
  const base = `${stage}:${kind}`;
  return occurrence === 1 ? base : `${base}#${occurrence}`;
}

export function pieceStreamOf(
  { stage, kind, occurrence, streamId }: PieceStep,
  attemptSeed: string,
): { seed: string; rng: SeededRandom } {
  if (streamId === undefined)
    return {
      seed: attemptSeed,
      rng: deriveStream(attemptSeed, pieceStreamLabel(stage, kind, occurrence)),
    };
  const rng = deriveStream(attemptSeed, `${stage}:${kind}@${streamId}`);
  return { seed: rng.state.seed, rng };
}
