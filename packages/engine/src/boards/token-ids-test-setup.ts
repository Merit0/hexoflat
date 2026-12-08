import { BATTLE_CREATURES } from '../battle/battle-catalogue';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';

const BOARD_SCOPED = /^.+:(?:\d+:\d+|t\d+)$/;
const COVERED = /^(.+):covered$/;
const COORDINATE_FALLBACK = /^\d+:\d+:[a-z][\w-]*$/;
const PARTICIPANT = new RegExp(
  `^(?:${Object.keys(BATTLE_CREATURES)
    .filter((kind) => kind !== 'hero')
    .join('|')})-\\d+$`,
);

export function isTokenIdLike(value: string): boolean {
  const covered = COVERED.exec(value);
  if (covered) return BOARD_SCOPED.test(covered[1]);
  return BOARD_SCOPED.test(value) || COORDINATE_FALLBACK.test(value) || PARTICIPANT.test(value);
}

export function normalizeTokenIds<T>(snapshot: T): T {
  const names = new Map<string, string>();
  const nameOf = (value: string): string => {
    const covered = COVERED.exec(value);
    if (covered && isTokenIdLike(covered[1])) return `${nameOf(covered[1])}:covered`;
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

interface PlacedBoardJson {
  tiles: readonly {
    coordinates: IHexCoordinates;
    hexobject?: { id: string; hexobjectKey: string } | null;
    hiddenObject?: { id: string; hexobjectKey: string } | null;
  }[];
}

export function withCellKeyIds<T extends PlacedBoardJson>(board: T): T {
  const renamed = new Map<string, string>();
  for (const tile of board.tiles)
    for (const object of [tile.hiddenObject, tile.hexobject])
      if (object) renamed.set(object.id, fixtureTokenId(object.hexobjectKey, tile.coordinates));
  const objectIds = new Map<object, string>();
  for (const tile of board.tiles)
    for (const object of [tile.hexobject, tile.hiddenObject])
      if (object) objectIds.set(object, fixtureTokenId(object.hexobjectKey, tile.coordinates));
  const walk = (value: unknown): unknown => {
    if (typeof value === 'string') return renamed.get(value) ?? value;
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') {
      const own = objectIds.get(value);
      return Object.fromEntries(
        Object.entries(value).map(([key, inner]) => [key, key === 'id' && own ? own : walk(inner)]),
      );
    }
    return value;
  };
  return walk(board) as T;
}

export function participantName({ id, kind }: { id: string; kind: string }): string {
  const serial = /:t(\d+)$/.exec(id);
  return serial && kind !== 'hero' ? `${kind}-${serial[1]}` : id;
}
