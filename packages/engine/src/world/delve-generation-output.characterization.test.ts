import { describe, expect, it } from 'vitest';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { DELVE_PROFILES } from '../content/delves';
import { DELVE_LEVEL_KINDS, delveLevelBoard } from '../delves/delve-levels';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import type { ISerializedHexTile } from '../map/models/hex-map-model';
import { DELVE_LOCATION } from '../registry/location-key';
import { coordinateKey } from '../utils/hex-utils';
import { sha256Hex } from '../utils/hash/sha256';
import { buildServerWorld, type ServerWorld } from './server-world';

const SEEDS = 500;

type SavedObject = NonNullable<ISerializedHexTile['hexobject']>;

function withoutIds(world: ServerWorld): string {
  const json = world.map.toJSON();
  const placedAt = new Map<string, string>();
  for (const tile of json.tiles)
    for (const object of [tile.hexobject, tile.hiddenObject])
      if (object) placedAt.set(object.id, coordinateKey(tile.coordinates));
  const anonymous = (object: SavedObject | null | undefined) => {
    if (!object) return object;
    const guards = 'creature' in object ? object.creature.guards : undefined;
    return {
      ...object,
      id: '#',
      ...(guards && 'creature' in object
        ? { creature: { ...object.creature, guards: placedAt.get(guards) ?? 'unresolved' } }
        : {}),
    };
  };
  const tiles = json.tiles.map((tile) => ({
    ...tile,
    hexobject: anonymous(tile.hexobject),
    ...(tile.hiddenObject ? { hiddenObject: anonymous(tile.hiddenObject) } : {}),
  }));
  return JSON.stringify({
    map: { ...json, tiles },
    descriptor: world.descriptor,
    boardGeneration: world.boardGeneration,
    heroCoordinates: world.heroCoordinates,
    dropContext: world.dropContext,
  });
}

function digestOf(profileIndex: number, kind: (typeof DELVE_LEVEL_KINDS)[number]): string {
  const { recipe, params } = delveLevelBoard(DELVE_PROFILES[profileIndex], kind);
  const prints: string[] = [];
  for (let index = 0; index < SEEDS; index += 1) {
    const seed = `gen-id-05:${index}`;
    const created = runBoardPipeline(recipe, { seed, params });
    const world = buildServerWorld(
      {
        locationKey: DELVE_LOCATION,
        mapId: `delve-map-${index}`,
        worldSeed: seed,
        recipe,
        heroId: 'hero-1',
        sight: NO_GEAR,
      },
      created,
    );
    prints.push(withoutIds(world));
  }
  return sha256Hex(prints.join('\n'));
}

describe('REQ-GEN-ID-05: delve level output is the same as before the board-scoped ids', () => {
  it('500 seeds per delve profile and level give the recorded cells, tokens, squads, chests and descent', () => {
    const digests = Object.fromEntries(
      DELVE_PROFILES.flatMap(({ id }, profileIndex) =>
        DELVE_LEVEL_KINDS.map((kind) => [`${id}/${kind}`, digestOf(profileIndex, kind)]),
      ),
    );
    expect(digests).toMatchInlineSnapshot(`
      {
        "silesia-cave-north/boss": "1dc992a4c9318a359fbcbbb40452f9de0075af1289cfb6c0a2db5b78d72c4fdc",
        "silesia-cave-north/cave": "24f9476cacc1838167182b3d3820aee689d6a0a4e1205f021c400cf13c0bc26b",
        "silesia-cave-north/entry": "73aa78320165330b88ac97a6f5034b6b2cb0827f8a1aedb2b2061f54c70964e5",
        "silesia-cave-south/boss": "8bb988954f7e65220627454b0265d7aedc4207e02c5e36788f066de96381b201",
        "silesia-cave-south/cave": "0ca6713b62288b1a052a92d25c9d030a50121c137268e713df22aeee8392f4c7",
        "silesia-cave-south/entry": "e6689991dc78d5cf3f619b43822ca5fa241618820e31924bd14cfef55cb1c4a9",
        "silesia-cave-west/boss": "006597c826b1ba775d12dda9d1b22732eb2ad99c6a9184331bd2d1c9e0fe54a9",
        "silesia-cave-west/cave": "a244fecdff1ee767fa55fc77e47da032de1c755619bb033a21ef2cfe1957563f",
        "silesia-cave-west/entry": "741e9b0604daee87a7f883d612bbd24ae94874580dba30b9cbe1d684dd59ef2a",
      }
    `);
  });
});
