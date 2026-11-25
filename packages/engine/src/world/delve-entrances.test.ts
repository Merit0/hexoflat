import { describe, expect, it } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { installDelveEntrances } from './delve-entrances';
import { createServerWorld, deserializeWorld, serializeWorld } from './server-world';

const NORTH = { columnIndex: 10, rowIndex: 3 };
const WEST = { columnIndex: 8, rowIndex: 6 };
const SOUTH = { columnIndex: 10, rowIndex: 7 };

const tileAt = (map: HexMapModel, hex: IHexCoordinates) =>
  map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(hex))!;

function profileAt(map: HexMapModel, hex: IHexCoordinates): string | undefined {
  const { hexobject } = tileAt(map, hex);
  return hexobject?.groupType === EHexobjectGroup.CONSTRUCTION
    ? hexobject.construction.delveProfileId
    : undefined;
}

function silesiaBeforeDelves() {
  const world = createServerWorld('silesia', 'silesia-old', 'seed', 'hero-1');
  tileAt(world.map, NORTH).hexobject = HexObjectFactory.create(HEXOBJECT_KEYS.CAVE_ENTRANCE, NORTH);
  for (const hex of [WEST, SOUTH]) tileAt(world.map, hex).hexobject = null;
  return world;
}

const saved = (world: ReturnType<typeof silesiaBeforeDelves>) =>
  JSON.parse(JSON.stringify(serializeWorld(world))) as unknown;

describe('the cave entrances of a Silesia saved before delves', () => {
  it('knows the drawn entrances by location', () => {
    expect(drawnDelveEntrances('silesia')).toEqual([
      { locationKey: 'silesia', hex: NORTH, profileId: 'silesia-cave-north' },
      { locationKey: 'silesia', hex: WEST, profileId: 'silesia-cave-west' },
      { locationKey: 'silesia', hex: SOUTH, profileId: 'silesia-cave-south' },
    ]);
    expect(drawnDelveEntrances('silesia-north')).toEqual([]);
  });

  it('gets the two new entrances and a profile on the old one when it is read', () => {
    const { map, mapId } = deserializeWorld(saved(silesiaBeforeDelves()), 0);
    expect(mapId).toBe('silesia-old');
    expect([NORTH, WEST, SOUTH].map((hex) => profileAt(map, hex))).toEqual([
      'silesia-cave-north',
      'silesia-cave-west',
      'silesia-cave-south',
    ]);
  });

  it('gets the very objects a freshly built Silesia has', () => {
    const fresh = createServerWorld('silesia', 'fresh', 'seed', 'hero-1').map;
    const { map } = deserializeWorld(saved(silesiaBeforeDelves()), 0);
    for (const hex of [NORTH, WEST, SOUTH])
      expect(tileAt(map, hex).hexobject).toEqual(tileAt(fresh, hex).hexobject);
  });

  it('changes nothing on the second read', () => {
    const first = deserializeWorld(saved(silesiaBeforeDelves()), 0);
    const document = JSON.stringify(serializeWorld(first));
    const second = deserializeWorld(JSON.parse(document), 0);
    expect(JSON.stringify(serializeWorld(second))).toBe(document);
    expect(installDelveEntrances(second.map, 'silesia', null)).toEqual([]);
  });

  it('never builds on the hero or over another object, and does it on a later read', () => {
    const world = silesiaBeforeDelves();
    world.heroCoordinates = { ...WEST };
    tileAt(world.map, SOUTH).hexobject = HexObjectFactory.create(HEXOBJECT_KEYS.COINS, SOUTH);
    const { map } = deserializeWorld(saved(world), 0);
    expect(tileAt(map, WEST).hexobject).toBeNull();
    expect(tileAt(map, SOUTH).hexobject?.hexobjectKey).toBe(HEXOBJECT_KEYS.COINS);
    tileAt(map, SOUTH).hexobject = null;
    expect(installDelveEntrances(map, 'silesia', { columnIndex: 2, rowIndex: 9 })).toEqual([
      WEST,
      SOUTH,
    ]);
  });

  it('touches no other location', () => {
    const camp = createServerWorld('camping', 'camp', 'seed', 'hero-1');
    expect(installDelveEntrances(camp.map, 'camping', null)).toEqual([]);
  });
});
