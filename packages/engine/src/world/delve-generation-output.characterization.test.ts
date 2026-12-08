import { describe, expect, it } from 'vitest';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { DELVE_PROFILES } from '../content/delves';
import { DELVE_LEVEL_KINDS, delveLevelBoard } from '../delves/delve-levels';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import type { ISerializedHexTile } from '../map/models/hex-map-model';
import { DELVE_LOCATION } from '../registry/location-key';
import { coordinateKey } from '../utils/hex-utils';
import { sha256Hex } from '../utils/hash/sha256';
import { normalizeTokenIds } from '../boards/token-ids-test-setup';
import { buildServerWorld, type ServerWorld } from './server-world';
import { testGame } from './game-boards-test-setup';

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
  return JSON.stringify(
    normalizeTokenIds({
      map: world.map.toJSON(),
      descriptor: world.descriptor,
      boardGeneration: world.boardGeneration,
      heroCoordinates: world.heroCoordinates,
      dropContext: world.dropContext,
    }),
  );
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
    const mapId = `delve-map-${index}`;
    const created = runBoardPipeline(recipe, { boardId: mapId, seed, params, game: testGame() });
    const world = buildServerWorld(
      {
        locationKey: DELVE_LOCATION,
        mapId,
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
        "silesia-cave-north/boss": "08e57ad280f7d7f35611d42529e8916cd393c56b0b9b37270031331687d15473",
        "silesia-cave-north/cave": "2f245451973dd790fb903a955049c07cac5b0e3fc222c9df612620a23b86645c",
        "silesia-cave-north/entry": "33e4bec8f6caa025373b0f93c24edb5d22caf5d304be4876150b737a326b9ff5",
        "silesia-cave-south/boss": "db793a0afb8ae2bcf1cc647a7b6337865063736bd0fb7c5b84e81150846b3fdc",
        "silesia-cave-south/cave": "5382aff54d103344fdc727a337033b238a5e2dd87f5f390e749e07375d8c490e",
        "silesia-cave-south/entry": "eff6bb1e2c97d79ebe0e8d8830c6909dd2555005b72ebb662675361455d0f2ac",
        "silesia-cave-west/boss": "3011776a19f6c90aa1f3bf75b4f3af9e088a354d0a4097e7ac9b5eb5ea9972f7",
        "silesia-cave-west/cave": "bd4726ace85146873b1768a4cff4662e04dc6e77eef079f17f903c50bbb2652a",
        "silesia-cave-west/entry": "659ec174246541a6d6a378d8ed7e5f868dbbee7f0d0ad43bb814eae5191e7096",
      }
    `);
  });
});

describe('REQ-GEN-KEY-02: delve level output is the same after token keys moved into board data', () => {
  it('500 seeds per delve profile and level give the recorded maps with token ids', () => {
    expect(digestTable('full')).toMatchInlineSnapshot(`
      {
        "silesia-cave-north/boss": "3a9f58f69f32ad7607b58f19d5002ee4c39b40bf6f2ffcc86c80b7751297d6b9",
        "silesia-cave-north/cave": "c9d7c5236d5a46ad49370696e5e182309e8a7c87fda36acd3b0acea4f661d6e2",
        "silesia-cave-north/entry": "d280ff760eb4556d99551e3697c70b634ba63735ad326db795874a1208b8b376",
        "silesia-cave-south/boss": "adefc26e1a4aaec4133c0ba605f921e54b828e10c34b2845d5d16f697cb5d2c4",
        "silesia-cave-south/cave": "87000dc5f1fa81036860b8c7010e9a18a599b24c05592b8f78dabe03b82057ee",
        "silesia-cave-south/entry": "ba14516c683c86c1dc19359a82a50df714c2dcfe3f3323392a2835db50e8abdb",
        "silesia-cave-west/boss": "70309498e01e8614b7b76bd9ae174966b2c3c551555cd9de93aa7b6b53dd75f3",
        "silesia-cave-west/cave": "e14db69125a83c198cbb2df64e4a2a32834cf3474b42c0db89ce5208c3fe7ed0",
        "silesia-cave-west/entry": "63e01d5046fea79d8be4ede2119a37529465c013648c722b270e15c81fdb9f36",
      }
    `);
  });
});
