import { sha256Hex } from '../utils/hash/sha256';

/** Per-attempt seed, derived from the board seed plus a retry counter, used to try a fresh assembly after a rejected attempt without touching the board seed itself. */
export function attemptSeed(boardSeedValue: string, attemptIndex: number): string {
  return sha256Hex(`${boardSeedValue}:${attemptIndex}`);
}
