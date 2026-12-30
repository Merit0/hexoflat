import { contentKey } from '@hexoflat/engine/content/content-keys';
import { stackLimitOf } from '@hexoflat/engine/content/content-accessors';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { shownKindOf } from '@hexoflat/engine/world/server-world';
import type { BoardSnapshot } from '@/services/world/board-snapshot';

type Tokens = BoardSnapshot['tokens'];
type TokenView = Tokens[number];

function stackKeyOf({ kind, coordinates }: TokenView): string | null {
  return stackLimitOf(contentKey(kind)) > 1 ? `${coordinateKey(coordinates)}|${kind}` : null;
}

export function stackOf(tokens: Tokens, token: TokenView): readonly TokenView[] {
  const key = stackKeyOf(token);
  return key === null ? [] : tokens.filter((other) => stackKeyOf(other) === key);
}

const looksLike = (a: TokenView, b: TokenView) =>
  a.face === b.face && shownKindOf(a) === shownKindOf(b);

export function coveredTokenIds(tokens: Tokens): ReadonlySet<string> {
  const covered = new Set<string>();
  const tops = new Map<string, TokenView>();
  for (const token of tokens) {
    const key = stackKeyOf(token);
    if (key === null) continue;
    const below = tops.get(key);
    if (below && looksLike(below, token)) covered.add(below.id);
    tops.set(key, token);
  }
  return covered;
}
