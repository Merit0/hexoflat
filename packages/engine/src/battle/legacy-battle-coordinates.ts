import { coordinateKey, offsetToAxial, type Axial } from '../utils/hex-utils';
import { battleHexFromCentreOffset } from './hex-battle-geom';

const LEGACY_KEY = /^-?\d+,-?\d+$/;

function isLegacyHex(value: object): value is Axial {
  const keys = Object.keys(value);
  return keys.length === 2 && keys.includes('q') && keys.includes('r');
}

function legacyKey(key: string): string {
  if (!LEGACY_KEY.test(key)) return key;
  const [q, r] = key.split(',').map(Number);
  return coordinateKey(battleHexFromCentreOffset({ q, r }));
}

function upcastContainer(container: unknown): unknown {
  if (!container || typeof container !== 'object') return container;
  const { at } = container as { at?: unknown };
  if (!at || typeof at !== 'object' || !isLegacyHex(at)) return container;
  return { ...container, at: offsetToAxial(battleHexFromCentreOffset(at)) };
}

function upcast(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(upcast);
  if (!value || typeof value !== 'object') return value;
  if (isLegacyHex(value)) return battleHexFromCentreOffset(value);
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      legacyKey(key),
      key === 'container' ? upcastContainer(inner) : upcast(inner),
    ]),
  );
}

export function readLegacyBattleCoordinates(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object') return raw;
  const board = (raw as { board?: unknown }).board;
  if (!board || typeof board !== 'object') return raw;
  return Object.keys(board).some((key) => LEGACY_KEY.test(key)) ? upcast(raw) : raw;
}
