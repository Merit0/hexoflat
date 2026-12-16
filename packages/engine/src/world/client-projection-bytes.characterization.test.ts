import { describe, expect, it } from 'vitest';
import { emptyDelves, openDelve } from '../delves/delve-record';
import { delveProfileOf } from '../content/delves';
import { EHexActionType } from '../enums/hex-action-type';
import { emptyInventoryState, mintItem } from '../inventory/inventory-state';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { sha256Hex } from '../utils/hash/sha256';
import { coordinateKey, getHexNeighbors } from '../utils/hex-utils';
import { projectWorldForClient, type BoardView } from './client-projection';
import { createDelveWorld } from './delve-world';
import { game, HERO, inside, place } from './delve-world-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import { serializeWorld, type ServerWorld } from './server-world';
import { deserializeWorldDocument, serializeWorldDocument } from './static-board-document';
import type { TravelRun } from './travel-types';
import { actWorld, stepWorld } from './world-commands';
import { testGame } from './game-boards-test-setup';
import { tokenIdOn } from './token-commands';

const VIEWS: BoardView[] = ['PLAYER', 'DEV_WHOLE_BOARD'];

function bytesOf(world: ServerWorld): Record<BoardView, string> {
  const hashes = VIEWS.map((view) => [
    view,
    sha256Hex(JSON.stringify(projectWorldForClient(serializeWorld(world), view))).slice(0, 16),
  ]);
  return Object.fromEntries(hashes) as Record<BoardView, string>;
}

function reload(world: ServerWorld, now: number): ServerWorld {
  const stored: unknown = JSON.parse(JSON.stringify(serializeWorldDocument(world)));
  return deserializeWorldDocument(stored, { now, sight: NO_GEAR, game: testGame() });
}

function locationWorld(key: LocationKey): ServerWorld {
  return createServerWorld(key, `ts3-${key}`, 'ts3-seed', HERO, NO_GEAR, testGame());
}

function delveEntryWorld(): ServerWorld {
  const { record } = openDelve(emptyDelves(), {
    heroId: HERO,
    entranceId: 'silesia.10-3',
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
      'cave',
    ] as const
  ).map((key): [string, () => ServerWorld] => [key, () => locationWorld(key)]),
  ['delve-entry', delveEntryWorld],
];

type Board = 'static' | 'delve';

function runOn(board: Board): TravelRun {
  if (board === 'delve') return inside().run;
  const { run } = game();
  const { locationKey, mapId, heroCoordinates } = run.world;
  run.progress.presence = { locationKey, mapId, coordinates: { ...heroCoordinates! } };
  return run;
}

function freeStep(world: ServerWorld, visited: Set<string>): IHexCoordinates | null {
  const near = new Set(getHexNeighbors(world.heroCoordinates!).map(coordinateKey));
  const free = world.map.tiles
    .filter(
      (tile) =>
        near.has(coordinateKey(tile.coordinates)) &&
        !visited.has(coordinateKey(tile.coordinates)) &&
        tile.isRevealed &&
        tokenIdOn(world.map, tile) === null &&
        tokenIdOn(world.map, tile, 'COVERED') === null &&
        tile.terrain === 'ground',
    )
    .map((tile) => tile.coordinates)
    .sort((a, b) => coordinateKey(a).localeCompare(coordinateKey(b)));
  return free[0] ?? null;
}

function walkBytes(board: Board, steps: number) {
  let run = runOn(board);
  run.progress.knowledge.current = 50;
  const visited = new Set([coordinateKey(run.world.heroCoordinates!)]);
  const rows = [{ step: 'start', ...bytesOf(run.world) }];
  for (let i = 0; i < steps; i++) {
    const target = freeStep(run.world, visited);
    if (!target) break;
    visited.add(coordinateKey(target));
    const out = stepWorld(run, target);
    if (!out.ok) break;
    run = { ...run, world: out.world, progress: out.progress, inventory: out.inventory };
    rows.push({ step: coordinateKey(target), ...bytesOf(run.world) });
  }
  rows.push({ step: 'reload', ...bytesOf(reload(run.world, run.now)) });
  return rows;
}

function engagedBytes(board: Board) {
  const run = runOn(board);
  run.progress.knowledge.current = 50;
  const inventory = emptyInventoryState(HERO);
  inventory.equip.weapon = mintItem(inventory, HEXOBJECT_KEYS.SWORD, 1);
  const squadAt = place(run.world, HEXOBJECT_KEYS.SKELETON_PACK);
  const attack = actWorld(
    { ...run, inventory },
    {
      heroId: HERO,
      coordinates: squadAt,
      actionType: EHexActionType.ATTACK,
      toolKey: HEXOBJECT_KEYS.HAND,
      now: run.now,
    },
  );
  if (!attack.ok) throw new Error(`refused: ${attack.code}`);
  return {
    engaged: bytesOf(attack.world),
    reloaded: bytesOf(reload(attack.world, run.now)),
  };
}

describe('REQ-TS-03 characterization: the client projection keeps its bytes', () => {
  it.skip.each(LOCATIONS)('%s: on entry and after save and load', (_key, build) => {
    const world = build();
    expect({ entry: bytesOf(world), reloaded: bytesOf(reload(world, 0)) }).toMatchSnapshot();
  });

  it.skip.each(['static', 'delve'] as const)('%s board: after each step and a reload', (board) => {
    expect(walkBytes(board, 4)).toMatchSnapshot();
  });

  it.skip.each(['static', 'delve'] as const)('%s board: with an engaged squad', (board) => {
    expect(engagedBytes(board)).toMatchSnapshot();
  });
});
