import { describe, expect, it } from 'vitest';
import { runBoardPipeline } from '../boards/pipeline/run-board-pipeline';
import { delveProfileOf } from '../content/delves';
import { delveLevelBoard, type DelveLevelKind } from '../delves/delve-levels';
import { emptyDelves, openDelve } from '../delves/delve-record';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import type { LocationKey } from '../registry/location-key';
import { sha256Hex } from '../utils/hash/sha256';
import { projectWorldForClient } from './client-projection';
import { createDelveWorld } from './delve-world';
import { buildServerWorld, serializeWorld, type ServerWorld } from './server-world';
import { createServerWorld } from './hero-presence-test-setup';
import { testGame } from './game-boards-test-setup';
import { servedTop } from './served-tile-test-setup';

const HERO = 'hero-c1';
const SEED = 'c1-seed';
const PROFILE = delveProfileOf('silesia-cave-north');

function locationWorld(key: LocationKey): ServerWorld {
  return createServerWorld(key, `c1-${key}`, SEED, HERO, NO_GEAR, testGame());
}

function entryWorld(): ServerWorld {
  const { record } = openDelve(emptyDelves(), {
    heroId: HERO,
    entranceId: 'silesia.10-3',
    secret: SEED,
    profile: PROFILE,
  });
  return createDelveWorld(record, HERO, NO_GEAR, testGame());
}

function levelWorld(kind: DelveLevelKind): ServerWorld {
  const { recipe, params } = delveLevelBoard(PROFILE, kind);
  return buildServerWorld(
    {
      locationKey: 'cave',
      mapId: `c1-${kind}`,
      worldSeed: SEED,
      recipe,
      heroId: HERO,
      sight: NO_GEAR,
    },
    runBoardPipeline(recipe, { boardId: `c1-${kind}`, seed: SEED, params, game: testGame() }),
  );
}

const BOARDS: [string, () => ServerWorld][] = [
  ...(
    [
      'camping',
      'silesia',
      'silesia-north',
      'silesia-west',
      'silesia-east',
      'silesia-south',
      'cave',
    ] as const
  ).map((key): [string, () => ServerWorld] => [key, () => locationWorld(key)]),
  ['delve-entry', entryWorld],
  ['delve-cave', () => levelWorld('cave')],
  ['cave-boss', () => levelWorld('boss')],
];

function entryView(world: ServerWorld) {
  const projected = projectWorldForClient(serializeWorld(world), 'PLAYER');
  const { tiles } = projected.map;
  return {
    cells: tiles.length,
    revealed: tiles.filter((tile) => tile.isRevealed).length,
    tokens: tiles.filter((tile) => servedTop(tile)).length,
    hash: sha256Hex(JSON.stringify(projected)).slice(0, 16),
  };
}

const EXPECTED: Record<string, ReturnType<typeof entryView>> = {
  camping: { cells: 61, revealed: 61, tokens: 30, hash: 'a5b5ef47b5b42db2' },
  silesia: { cells: 302, revealed: 80, tokens: 23, hash: '3212fc9b7ec20841' },
  'silesia-north': { cells: 306, revealed: 178, tokens: 111, hash: '0bd6efcc300a2c75' },
  'silesia-west': { cells: 306, revealed: 76, tokens: 18, hash: '7abcb537efa2d446' },
  'silesia-east': { cells: 306, revealed: 160, tokens: 90, hash: '3b8bf367934fd0e8' },
  'silesia-south': { cells: 306, revealed: 120, tokens: 55, hash: 'c342f763f28cf4ac' },
  cave: { cells: 146, revealed: 7, tokens: 4, hash: '39b0d42bb4886b22' },
  'delve-entry': { cells: 74, revealed: 7, tokens: 3, hash: 'c4e483907cbf6306' },
  'delve-cave': { cells: 143, revealed: 7, tokens: 4, hash: '60114018b0f1e13f' },
  'cave-boss': { cells: 143, revealed: 7, tokens: 4, hash: '4400f8812e4119cb' },
};

describe('REQ-GEN-FOG-08 C1 the player projection of every board on entry', () => {
  it.skip.each(BOARDS)('%s', (key, build) => {
    const view = entryView(build());
    expect(entryView(build())).toEqual(view);
    expect(view).toEqual(EXPECTED[key]);
  });
});
