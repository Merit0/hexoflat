import { BATTLE_CREATURES } from '../battle/battle-catalogue';

const BOARD_SCOPED = /^.+:(?:\d+:\d+|t\d+)$/;
const COORDINATE_FALLBACK = /^\d+:\d+:[a-z][\w-]*$/;
const PARTICIPANT = new RegExp(
  `^(?:${Object.keys(BATTLE_CREATURES)
    .filter((kind) => kind !== 'hero')
    .join('|')})-\\d+$`,
);

export function isTokenIdLike(value: string): boolean {
  return BOARD_SCOPED.test(value) || COORDINATE_FALLBACK.test(value) || PARTICIPANT.test(value);
}

export function normalizeTokenIds<T>(snapshot: T): T {
  const names = new Map<string, string>();
  const nameOf = (value: string): string => {
    if (!isTokenIdLike(value)) return value;
    const known = names.get(value);
    if (known) return known;
    const name = `<token#${names.size + 1}>`;
    names.set(value, name);
    return name;
  };
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') return nameOf(value);
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([key, inner]) => [nameOf(key), walk(inner)]),
      );
    }
    return value;
  };
  return walk(snapshot) as T;
}
