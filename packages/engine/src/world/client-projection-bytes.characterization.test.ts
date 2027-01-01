import { describe, expect, it } from 'vitest';
import { emptyDelves, openDelve } from '../delves/delve-record';
import { delveProfileOf } from '../content/delves';
import { EHexActionType } from '../enums/hex-action-type';
import { NO_GEAR } from './hero-sight-test-setup';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { startSquadAction } from '../squads/apply-squad';
import { sha256Hex } from '../utils/hash/sha256';
import { projectWorldForClient, type BoardView } from './client-projection';
import { createDelveWorld } from './delve-world';
import { game, HERO, inside, place } from './delve-world-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import { type ServerWorld } from './server-world';
import { reloadedWorld } from './saved-board-test-setup';
import { presenceOn } from './board-arrival';
import type { TravelRun } from './travel-types';
import { heroOf, stateOf } from './world-commands';
import { testGame } from './game-boards-test-setup';

const VIEWS: BoardView[] = ['PLAYER', 'DEV_WHOLE_BOARD'];

function bytesOf(world: ServerWorld): Record<BoardView, string> {
  const hashes = VIEWS.map((view) => [
    view,
    sha256Hex(JSON.stringify(projectWorldForClient(world, view))).slice(0, 16),
  ]);
  return Object.fromEntries(hashes) as Record<BoardView, string>;
}

function locationWorld(key: LocationKey): ServerWorld {
  return createServerWorld(key, `ts3-${key}`, 'ts3-seed', HERO, NO_GEAR, testGame());
}

function delveEntryWorld(): ServerWorld {
  const { record } = openDelve(emptyDelves(), {
    heroId: HERO,
    entranceId: 'silesia.10:3',
    secret: 'ts3-seed',
    profile: delveProfileOf('silesia-cave-north'),
  });
  return createDelveWorld(record, HERO, NO_GEAR, testGame());
}

const LOCATIONS: [string, () => ServerWorld][] = [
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
  ['delve-entry', delveEntryWorld],
];

type Board = 'static' | 'delve';

function runOn(board: Board): TravelRun {
  if (board === 'delve') return inside().run;
  const { run } = game();
  run.progress.presence = presenceOn(run.world);
  return run;
}

function engagedBytes(board: Board) {
  const run = runOn(board);
  const squadAt = place(run.world, HEXOBJECT_KEYS.SKELETON_PACK);
  const state = stateOf(run, heroOf(run)!);
  const attack = startSquadAction(state, run.world.map.tileAt(squadAt)!, {
    heroId: HERO,
    actionType: EHexActionType.ATTACK,
    now: run.now,
  });
  if (!attack.ok) throw new Error(`refused: ${attack.reason}`);
  const engagedWorld = { ...run.world, engagement: state.engagement ?? null };
  return {
    engaged: bytesOf(engagedWorld),
    reloaded: bytesOf(reloadedWorld(engagedWorld)),
  };
}

describe('REQ-TS-03 characterization: the client projection keeps its bytes', () => {
  it.each(LOCATIONS)('%s: on entry and after save and load', (_key, build) => {
    const world = build();
    expect(bytesOf(reloadedWorld(world))).toEqual(bytesOf(world));
  });

  it.each(['static', 'delve'] as const)('%s board: with an engaged squad', (board) => {
    const { engaged, reloaded } = engagedBytes(board);
    expect(reloaded).toEqual(engaged);
  });
});
