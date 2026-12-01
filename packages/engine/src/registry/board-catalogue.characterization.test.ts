import { describe, expect, it } from 'vitest';
import { EDimension } from '../dimensions/dimensions';
import { MapRegistry } from './world-map-registry';
import {
  CAMP_LOCATION,
  DELVE_LOCATION,
  LOCATION_DIMENSIONS,
  LOCATION_KEYS,
  isSurfaceLocation,
  type LocationKey,
} from './location-key';
import { objectActionDestination } from '../map/object-transition';
import { EHexActionType } from '../enums/hex-action-type';
import { CONTENT } from '../content/content-map';
import { gateConnects, returnPortalConnects } from '../dimensions/world-connections';
import { BOARD_MODELS } from '../content/boards/models';
import { BOARD_ATLAS } from '../content/boards/atlas';
import { delveEntranceId, delveEntranceLocation } from '../delves/delve-record';
import { HOME_LOCATION } from '../world/enter-rule';
import { RESPAWN_LOCATION } from '../world/respawn-world';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';

const LOCATIONS = [
  'camping',
  'silesia',
  'silesia-north',
  'silesia-west',
  'silesia-east',
  'silesia-south',
  'cave',
];

const REGISTRY = {
  camping: ['Camping', 'STATIC', EDimension.EARTH, 'ALL_REVEALED', 'homeland-gate', 'free'],
  silesia: ['Silesia', 'STATIC', EDimension.EARTH, 'FOG', 'camping-entrance', 'paid'],
  'silesia-north': ['Silesia North', 'STATIC', EDimension.EARTH, 'FOG', undefined, 'paid'],
  'silesia-west': ['Silesia West', 'STATIC', EDimension.EARTH, 'FOG', undefined, 'paid'],
  'silesia-east': ['Silesia East', 'STATIC', EDimension.EARTH, 'FOG', undefined, 'paid'],
  'silesia-south': ['Silesia South', 'STATIC', EDimension.EARTH, 'FOG', undefined, 'paid'],
  cave: ['Skeletor Kingdom', 'DUNGEON', EDimension.UNDERWORLD, 'FOG', 'cave-exit', 'paid'],
} as const;

const worldGates = () =>
  Object.entries(CONTENT).flatMap(([key, entry]) => {
    const enter = (entry as { enter?: { type: string; locationKey?: string } } | undefined)?.enter;
    return enter?.type === 'WORLD' ? [[key, enter.locationKey] as const] : [];
  });

describe('board catalogue characterization', () => {
  it('lists the location keys in order', () => {
    expect([...LOCATION_KEYS]).toEqual(LOCATIONS);
  });

  it('gives each location its execution dimension', () => {
    expect(LOCATION_DIMENSIONS).toEqual({
      camping: EDimension.EARTH,
      silesia: EDimension.EARTH,
      'silesia-north': EDimension.EARTH,
      'silesia-west': EDimension.EARTH,
      'silesia-east': EDimension.EARTH,
      'silesia-south': EDimension.EARTH,
      cave: EDimension.UNDERWORLD,
    });
  });

  it.each(Object.entries(REGISTRY))(
    'registers %s with its title, kind, dimension, fog, entry object and willZone',
    (key, [title, boardKind, dimension, fog, entry, willZone]) => {
      const def = MapRegistry.get(key as keyof typeof REGISTRY);
      expect(def.key).toBe(key);
      expect(def.title).toBe(title);
      expect(def.boardKind).toBe(boardKind);
      expect(def.dimension).toBe(dimension);
      expect(def.fogPolicy).toBe(fog);
      expect(def.entryHexobjectKey).toBe(entry);
      expect(def.willZone).toBe(willZone);
      expect(def.safeZoneRadius).toBe(1);
      expect(def.recipe.id).toBe(key);
      expect(def.staticDrawing?.id).toBe(boardKind === 'STATIC' ? key : undefined);
    },
  );

  it('keeps the generated board models and the atlas', () => {
    expect(Object.keys(BOARD_MODELS)).toEqual([
      'cave',
      'cave-boss',
      'delve-entry',
      'delve-cave',
      'battlefield-crypt',
      'treasure-seeker-map',
    ]);
    expect(BOARD_ATLAS).toEqual({
      silesia: { x: 0, y: 0 },
      'silesia-north': { x: 0, y: -1 },
      'silesia-west': { x: -1, y: 0 },
      'silesia-east': { x: 1, y: 0 },
      'silesia-south': { x: 0, y: 1 },
    });
  });
});

describe('board catalogue characterization: gates, portals and delves', () => {
  it('sends each world gate to its content target', () => {
    expect(worldGates()).toEqual(
      expect.arrayContaining([
        ['camping-entrance', 'camping'],
        ['homeland-gate', 'silesia'],
        ['cave-entrance', 'cave'],
        ['cave-exit', 'silesia'],
        ['delve-descent', 'cave'],
        ['delve-exit-portal', 'silesia'],
      ]),
    );
    expect(worldGates()).toHaveLength(6);
  });

  it('connects every gate placed on a location board to its content target', () => {
    const placed = LOCATION_KEYS.flatMap((from) =>
      MapRegistry.get(from)
        .create({ seed: 'gates' })
        .map.tiles.flatMap((tile) => {
          const enter = objectActionDestination(tile.hexobject, EHexActionType.ENTER);
          return enter?.type === 'WORLD'
            ? [`${from}>${enter.locationKey}:${tile.hexobject!.hexobjectKey}`]
            : [];
        }),
    );
    expect([...new Set(placed)].sort()).toEqual(
      [
        'camping>silesia:homeland-gate',
        'silesia>camping:camping-entrance',
        'silesia>cave:cave-entrance',
        'silesia-north>cave:cave-entrance',
        'silesia-south>cave:cave-entrance',
        'cave>cave:delve-descent',
        'cave>silesia:cave-exit',
      ].sort(),
    );
    for (const gate of [...placed, 'cave>silesia:delve-exit-portal']) {
      const [from, rest] = gate.split('>');
      const [to, key] = rest.split(':');
      expect(gateConnects(from as LocationKey, to as LocationKey, key), gate).toBe(true);
    }
  });

  it('refuses a gate between boards its role does not join', () => {
    expect(gateConnects('camping', 'cave', 'cave-entrance')).toBe(false);
    expect(gateConnects('cave', 'camping', 'camping-entrance')).toBe(false);
    expect(gateConnects('cave', 'camping', 'cave-exit')).toBe(false);
    expect(gateConnects('camping', 'cave', 'homeland-gate')).toBe(false);
    expect(gateConnects('silesia', 'silesia-north', 'cave-entrance')).toBe(false);
    expect(gateConnects('silesia', 'cave', 'homeland-gate')).toBe(false);
  });

  it('lets the return portal open everywhere but the camp', () => {
    expect(LOCATION_KEYS.filter(returnPortalConnects)).toEqual(
      LOCATIONS.filter((key) => key !== 'camping'),
    );
  });

  it('returns from a delve to the board of the entrance used', () => {
    const north = delveEntranceId('silesia-north', { columnIndex: 10, rowIndex: 3 });
    expect(delveEntranceLocation(north)).toBe('silesia-north');
    expect(delveEntranceLocation(delveEntranceId('silesia', { columnIndex: 1, rowIndex: 2 }))).toBe(
      'silesia',
    );
    expect(() => delveEntranceLocation('atlantis.1-2')).toThrow(/no known location/);
  });

  it('opens the delve fixture from the first drawn entrance of silesia', () => {
    expect(drawnDelveEntrances('silesia').length).toBeGreaterThan(0);
  });

  it('names the camp, the home, the respawn and the delve locations', () => {
    expect(CAMP_LOCATION).toBe('camping');
    expect(HOME_LOCATION).toBe('camping');
    expect(RESPAWN_LOCATION).toBe('camping');
    expect(DELVE_LOCATION).toBe('cave');
    expect(LOCATION_KEYS.filter(isSurfaceLocation)).toEqual(
      LOCATIONS.filter((key) => key !== 'cave'),
    );
  });
});
