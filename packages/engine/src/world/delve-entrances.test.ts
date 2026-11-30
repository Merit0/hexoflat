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
  return world;
}

const saved = (world: ReturnType<typeof silesiaBeforeDelves>) =>
  JSON.parse(JSON.stringify(serializeWorld(world))) as unknown;

describe('the cave entrances of a Silesia saved before delves', () => {
  it('knows the drawn entrances by location', () => {
    expect(drawnDelveEntrances('silesia')).toEqual([
      { locationKey: 'silesia', hex: NORTH, profileId: 'silesia-cave-north' },
    ]);
    expect(drawnDelveEntrances('silesia-north')).toEqual([
      {
        locationKey: 'silesia-north',
        hex: { columnIndex: 13, rowIndex: 11 },
        profileId: 'silesia-cave-west',
      },
    ]);
    expect(drawnDelveEntrances('silesia-south')).toEqual([
      {
        locationKey: 'silesia-south',
        hex: { columnIndex: 11, rowIndex: 3 },
        profileId: 'silesia-cave-south',
      },
    ]);
    expect(drawnDelveEntrances('silesia-west')).toEqual([]);
    expect(drawnDelveEntrances('silesia-east')).toEqual([]);
  });

  it('gets a profile on the old entrance when it is read', () => {
    const { map, mapId } = deserializeWorld(saved(silesiaBeforeDelves()), 0);
    expect(mapId).toBe('silesia-old');
    expect(profileAt(map, NORTH)).toBe('silesia-cave-north');
  });

  it('gets the very objects a freshly built Silesia has', () => {
    const fresh = createServerWorld('silesia', 'fresh', 'seed', 'hero-1').map;
    const { map } = deserializeWorld(saved(silesiaBeforeDelves()), 0);
    expect(tileAt(map, NORTH).hexobject).toEqual(tileAt(fresh, NORTH).hexobject);
  });

  it('changes nothing on the second read', () => {
    const first = deserializeWorld(saved(silesiaBeforeDelves()), 0);
    const document = JSON.stringify(serializeWorld(first));
    const second = deserializeWorld(JSON.parse(document), 0);
    expect(JSON.stringify(serializeWorld(second))).toBe(document);
    expect(installDelveEntrances(second.map, 'silesia', null)).toEqual([]);
  });

  it('never builds on the hero, and does it on a later read', () => {
    const world = silesiaBeforeDelves();
    tileAt(world.map, NORTH).hexobject = null;
    world.heroCoordinates = { ...NORTH };
    const { map } = deserializeWorld(saved(world), 0);
    expect(tileAt(map, NORTH).hexobject).toBeNull();
    expect(installDelveEntrances(map, 'silesia', { columnIndex: 2, rowIndex: 9 })).toEqual([NORTH]);
  });

  it('never builds over another object', () => {
    const world = silesiaBeforeDelves();
    tileAt(world.map, NORTH).hexobject = HexObjectFactory.create(HEXOBJECT_KEYS.COINS, NORTH);
    const { map } = deserializeWorld(saved(world), 0);
    expect(tileAt(map, NORTH).hexobject?.hexobjectKey).toBe(HEXOBJECT_KEYS.COINS);
  });

  it('touches no other location', () => {
    const camp = createServerWorld('camping', 'camp', 'seed', 'hero-1');
    expect(installDelveEntrances(camp.map, 'camping', null)).toEqual([]);
  });
});
