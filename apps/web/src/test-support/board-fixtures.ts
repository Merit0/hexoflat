import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import type { ClientTokenView } from '@hexoflat/engine/world/server-world';
import type { BoardSnapshot } from '@/services/world/board-snapshot';

export const heroTokenAt = (coordinates: ClientTokenView['coordinates']): ClientTokenView => ({
  id: 'fixture-hero',
  kind: HEXOBJECT_KEYS.HERO,
  coordinates,
  options: [],
});

export const tokenPileAt = (
  kind: string,
  count: number,
  at: ClientTokenView['coordinates'],
): ClientTokenView[] =>
  Array.from({ length: count }, (_, index) => ({
    id: `${kind}:${at.columnIndex}:${at.rowIndex}#${index}`,
    kind,
    coordinates: at,
    face: 'FRONT',
    options: [],
  }));

export function withHeroAt(
  board: BoardSnapshot,
  coordinates: ClientTokenView['coordinates'],
): BoardSnapshot {
  const held = board.tokens.find(({ kind }) => kind === HEXOBJECT_KEYS.HERO);
  const hero = { ...(held ?? heroTokenAt(coordinates)), coordinates };
  return { ...board, tokens: [...board.tokens.filter((token) => token !== held), hero] };
}
