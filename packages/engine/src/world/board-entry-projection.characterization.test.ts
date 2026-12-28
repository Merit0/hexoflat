import { describe, expect, it } from 'vitest';
import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';
import { delveProfileOf } from '../content/delves';
import { delveLevelBoard, type DelveLevelKind } from '../delves/delve-levels';
import { emptyDelves, openDelve } from '../delves/delve-record';
import { NO_GEAR } from './hero-sight-test-setup';
import type { LocationKey } from '../registry/location-key';
import { projectWorldForClient } from './client-projection';
import { createDelveWorld } from './delve-world';
import { buildServerWorld, type ServerWorld } from './server-world';
import { createServerWorld } from './hero-presence-test-setup';
import { inTestGame, testGame } from './game-boards-test-setup';

const HERO = 'hero-c1';
const SEED = 'c1-seed';
const PROFILE = delveProfileOf('silesia-cave-north');

function locationWorld(key: LocationKey): ServerWorld {
  return createServerWorld(key, `c1-${key}`, SEED, HERO, NO_GEAR, testGame());
}

function entryWorld(): ServerWorld {
  const { record } = openDelve(emptyDelves(), {
    heroId: HERO,
    entranceId: 'silesia.10:3',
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
      worldSeed: SEED,
      sight: NO_GEAR,
      background: recipe.background,
      fogPolicy: 'FOG',
    },
    inTestGame(
      runBoardPipeline(recipe, { boardId: `c1-${kind}`, mapId: 'cave', seed: SEED, params }),
    ),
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
      'aurora',
      'cave',
    ] as const
  ).map((key): [string, () => ServerWorld] => [key, () => locationWorld(key)]),
  ['delve-entry', entryWorld],
  ['delve-cave', () => levelWorld('cave')],
  ['cave-boss', () => levelWorld('boss')],
];

function entryView(world: ServerWorld) {
  return projectWorldForClient(world, 'PLAYER');
}

describe('REQ-GEN-FOG-08 C1 the player projection of every board on entry', () => {
  it.each(BOARDS)('%s', (_key, build) => {
    const view = entryView(build());
    expect(entryView(build())).toEqual(view);
    expect(view.cells).toHaveLength(build().map.cells.length);
  });
});
