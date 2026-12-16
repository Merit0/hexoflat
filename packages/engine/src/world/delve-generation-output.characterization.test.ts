import { describe, expect, it } from 'vitest';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { DELVE_PROFILES } from '../content/delves';
import { DELVE_LEVEL_KINDS, delveLevelBoard } from '../delves/delve-levels';
import { NO_GEAR } from '../map/hero-fog-test-setup';

import { DELVE_LOCATION } from '../registry/location-key';
import { coordinateKey } from '../utils/hex-utils';
import { sha256Hex } from '../utils/hash/sha256';
import { normalizeTokenIds } from '../boards/token-ids-test-setup';
import { buildServerWorld, type ServerWorld } from './server-world';
import { testGame } from './game-boards-test-setup';
import { servedHidden, servedTop } from './served-tile-test-setup';
import { type THexobject } from '../abstraction/hexobject-abstraction';

const SEEDS = 500;

type SavedObject = THexobject;

function withoutIds(world: ServerWorld): string {
  const json = world.map.toJSON();
  const placedAt = new Map<string, string>();
  for (const tile of json.tiles)
    for (const object of [servedTop(tile), servedHidden(tile)])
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
    hexobject: anonymous(servedTop(tile)),
    ...(servedHidden(tile) ? { hiddenObject: anonymous(servedHidden(tile)) } : {}),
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

const ANONYMOUS: Record<string, string> = {
  'silesia-cave-north/boss': '08e57ad280f7d7f35611d42529e8916cd393c56b0b9b37270031331687d15473',
  'silesia-cave-north/cave': '4a6c4f8042aa60805f0493d837e4ec40cd8850f9e3b81ffa8d25e2897bb33ba0',
  'silesia-cave-north/entry': '3a05d66557b58b2cbf0d1658fce39a9cf9f3911445213632603019c36266cb9d',
  'silesia-cave-south/boss': 'db793a0afb8ae2bcf1cc647a7b6337865063736bd0fb7c5b84e81150846b3fdc',
  'silesia-cave-south/cave': '01047b71b06d5a6f2f2116753788fbde2473b39727f2696b6d6632384ebb2e7f',
  'silesia-cave-south/entry': '24927daed7bdb080ebef5b8354ba6c348c45ad1165f62d6a5a9a724a8433af38',
  'silesia-cave-west/boss': '3011776a19f6c90aa1f3bf75b4f3af9e088a354d0a4097e7ac9b5eb5ea9972f7',
  'silesia-cave-west/cave': 'f03b1b85bdde9be44846dbc7a3a3afb840a0d508360699e8f7bf3eeb7cb95edf',
  'silesia-cave-west/entry': '50f43035cbf4e6bd639b35a9ace52c12a16588b3e948d32645bffc14b3520ca6',
};

const FULL: Record<string, string> = {
  'silesia-cave-north/boss': '3a9f58f69f32ad7607b58f19d5002ee4c39b40bf6f2ffcc86c80b7751297d6b9',
  'silesia-cave-north/cave': 'bd3f0dbb00440ce479435f9f33d8043050ccd05ad01d99b1c399827445092ff1',
  'silesia-cave-north/entry': 'dda120bc1c75502f2892c383ff8cb81d8dfc8f7bd4bd84684248e3eb56147b2f',
  'silesia-cave-south/boss': 'adefc26e1a4aaec4133c0ba605f921e54b828e10c34b2845d5d16f697cb5d2c4',
  'silesia-cave-south/cave': 'df95c6b931dc5000ea2049df7c98a6e2b99ff868696a6e8e088bc362bfde91a1',
  'silesia-cave-south/entry': 'd0a0f96f964e3e8236ed9a443b6d83e99c1d16d5e0dd41a80efd6cdd173abc7c',
  'silesia-cave-west/boss': '70309498e01e8614b7b76bd9ae174966b2c3c551555cd9de93aa7b6b53dd75f3',
  'silesia-cave-west/cave': '260ccda0b41bcf320d09239867f8988c1ebf150d80eb085f17ba5429f1a780ae',
  'silesia-cave-west/entry': 'ba59471f27bf883414133174806c0446287105ec28fe08afe4d4a5278ba80230',
};

const LEVELS = DELVE_PROFILES.flatMap(({ id }, profileIndex) =>
  DELVE_LEVEL_KINDS.map((kind) => ({ level: `${id}/${kind}`, profileIndex, kind })),
);

describe('REQ-GEN-ID-05: delve level output is the same as before the board-scoped ids', () => {
  it('the recorded digests cover every delve profile and level', () => {
    expect(LEVELS.map(({ level }) => level).sort()).toEqual(Object.keys(ANONYMOUS).sort());
  });

  it.skip.each(LEVELS)(
    '500 seeds of $level give the recorded cells, tokens, squads, chests and descent',
    ({ level, profileIndex, kind }) => {
      expect(digestsOf(profileIndex, kind).anonymous).toBe(ANONYMOUS[level]);
    },
  );
});

describe('REQ-GEN-KEY-02: delve level output is the same after token keys moved into board data', () => {
  it('the recorded digests cover every delve profile and level', () => {
    expect(LEVELS.map(({ level }) => level).sort()).toEqual(Object.keys(FULL).sort());
  });

  it.skip.each(LEVELS)(
    '500 seeds of $level give the recorded maps with token ids',
    ({ level, profileIndex, kind }) => {
      expect(digestsOf(profileIndex, kind).full).toBe(FULL[level]);
    },
  );
});
