import type { TokenFace } from '../abstraction/hexobject-abstraction';
import type HexMapModel from '../map/models/hex-map-model';
import { withOutcome } from './back-outcome';
import { croupierOf } from './game-boards';
import { isCovered, tokenOnBoard } from './token-commands';

export type TokenFlipRefusal =
  'HIDDEN' | 'TOKEN_COVERED' | 'TOKEN_SINGLE_SIDED' | 'OUTCOME_SEED_REQUIRED';
export type TokenFlip =
  | { readonly kind: 'FLIPPED'; readonly face: TokenFace }
  | { readonly kind: 'REFUSED'; readonly code: TokenFlipRefusal };

const OPPOSITE: Record<TokenFace, TokenFace> = { FRONT: 'BACK', BACK: 'FRONT' };

const refused = (code: TokenFlipRefusal): TokenFlip => ({ kind: 'REFUSED', code });

export function flipToken(map: HexMapModel, id: string, worldSeed?: string): TokenFlip {
  const token = tokenOnBoard(map, id);
  if (!token || token.concealed) return refused('HIDDEN');
  if (isCovered(map, id)) return refused('TOKEN_COVERED');
  if (!token.twoSided) return refused('TOKEN_SINGLE_SIDED');
  const face = OPPOSITE[token.twoSided.activeFace];
  const sides = withOutcome(token, token.twoSided, worldSeed);
  if (!sides) return refused('OUTCOME_SEED_REQUIRED');
  const twoSided = { ...sides, activeFace: face };
  croupierOf(map).changeTokenState(map, id, { ...token, twoSided });
  return { kind: 'FLIPPED', face };
}
