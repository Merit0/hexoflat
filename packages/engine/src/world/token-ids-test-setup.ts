import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';

const BOARD_SCOPED = /^.+:(?:\d+:\d+(?:#\d+)?|t\d+)$/;
const COORDINATE_FALLBACK = /^\d+:\d+:[a-z][\w-]*$/;

export function isTokenIdLike(value: string): boolean {
  return BOARD_SCOPED.test(value) || COORDINATE_FALLBACK.test(value);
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

export function fixtureTokenId(key: string, at: IHexCoordinates): string {
  return `${coordinateKey(at)}:${key}`;
}
