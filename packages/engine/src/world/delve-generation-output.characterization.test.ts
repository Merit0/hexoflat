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

function withIds(world: ServerWorld): string {
  return JSON.stringify({
    map: world.map.toJSON(),
    descriptor: world.descriptor,
    boardGeneration: world.boardGeneration,
    heroCoordinates: world.heroCoordinates,
    dropContext: world.dropContext,
  });
}

type LevelKind = (typeof DELVE_LEVEL_KINDS)[number];
type Digests = { anonymous: string; full: string };
const DIGESTS = new Map<string, Digests>();

function digestsOf(profileIndex: number, kind: LevelKind): Digests {
  const cacheKey = `${profileIndex}/${kind}`;
  const cached = DIGESTS.get(cacheKey);
  if (cached) return cached;
  const { recipe, params } = delveLevelBoard(DELVE_PROFILES[profileIndex], kind);
  const anonymous: string[] = [];
  const full: string[] = [];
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
    anonymous.push(withoutIds(world));
    full.push(withIds(world));
  }
  const digests = {
    anonymous: sha256Hex(anonymous.join('\n')),
    full: sha256Hex(full.join('\n')),
  };
  DIGESTS.set(cacheKey, digests);
  return digests;
}

function digestTable(pick: keyof Digests): Record<string, string> {
  return Object.fromEntries(
    DELVE_PROFILES.flatMap(({ id }, profileIndex) =>
      DELVE_LEVEL_KINDS.map((kind) => [`${id}/${kind}`, digestsOf(profileIndex, kind)[pick]]),
    ),
  );
}

describe('REQ-GEN-ID-05: delve level output is the same as before the board-scoped ids', () => {
  it('500 seeds per delve profile and level give the recorded cells, tokens, squads, chests and descent', () => {
    expect(digestTable('anonymous')).toMatchInlineSnapshot(`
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

describe('REQ-GEN-KEY-02: delve level output is the same after token keys moved into board data', () => {
  it('500 seeds per delve profile and level give the recorded maps with token ids', () => {
    expect(digestTable('full')).toMatchInlineSnapshot(`
      {
        "silesia-cave-north/boss": "b8b5a832d03aa6107214575265e189dd90daec5282411b292ab685bd2c14498c",
        "silesia-cave-north/cave": "7f183d446d6d8592b7f0fded8c81f9c33b4d5a5822085b2b66d0adb18c9b65cb",
        "silesia-cave-north/entry": "2b677e1c8172382bdb78d7e67c33bd8dccc706d1c5eee03064b680d1b13bbe21",
        "silesia-cave-south/boss": "a854d8637ea8720ae4e7a174a8847bb1acea5cdebab2266f45a180f8f421d166",
        "silesia-cave-south/cave": "24ad41910cf3ab055c28dede6e6910026534a8bdf7f8f104d75e5620aa39252d",
        "silesia-cave-south/entry": "351be1e8fe8b30fb1c217dbf929397cbdabe04e78d90706acd88403779247f8c",
        "silesia-cave-west/boss": "034b58c1cd4501946620196cd4e79d60e63cfd65a5c000b2fc53134005ace32c",
        "silesia-cave-west/cave": "f61b5b05de687010ca3032669afb1c540a51f1c8fb396f260dbd1bf592364ff5",
        "silesia-cave-west/entry": "26906c2262d05623102e416b0a2126c5500ccada2dccbce6fd157c0f6ee2af6e",
      }
    `);
  });
});
