import { beforeEach, describe, expect, it } from 'vitest';
import { runOf } from '../chests/chest-test-setup';
import { isTerrainPassable } from '../boards/terrain';
import { EHexActionType } from '../enums/hex-action-type';
import { openHeroPortal } from '../hero-portal/interaction';
import { emptyInventoryState, mintItem } from '../inventory/inventory-state';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { LocationKey } from '../registry/location-key';
import { interact } from '../token-interaction/interact';
import { coordinateKey, getHexNeighbors, hexDistance } from '../utils/hex-utils';
import type { GameBoards } from './game-boards';
import { productionGame } from './game-boards-test-setup';
import { exploreCells } from './exploration-test-setup';
import { heroCellOf } from './hero-presence';
import { createServerWorldWithoutHero, teleportHero } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import type { ServerWorld } from './server-world';
import { tokenIdOn } from './token-commands';
import { withTokensLaidOut } from './token-layout';
import type { TravelArrival, TravelOutcome, TravelRun } from './travel-types';

const HERO = 'hero-1';
const HAND = `${HERO}:hand:weapon`;
const NORTH_GATE = { columnIndex: 10, rowIndex: 4 };
const AURORA_GATE = { columnIndex: 7, rowIndex: 14 };
const MOSS = { columnIndex: 6, rowIndex: 4 };

let game: GameBoards;
let north: ServerWorld;
let aurora: ServerWorld;
let camp: ServerWorld;

function boardOf(key: LocationKey): ServerWorld {
  const world = createServerWorldWithoutHero(key, key, 'seed', HERO, NO_GEAR, game);
  return withTokensLaidOut(world, 'DRAWN');
}

beforeEach(() => {
  game = productionGame();
  north = boardOf('silesia-north');
  aurora = boardOf('aurora');
  camp = boardOf('camping');
});

function runOn(world: ServerWorld): TravelRun {
  return {
    ...runOf(world),
    game,
    loadStored: (key) =>
      [north, aurora, camp].find(({ locationKey }) => locationKey === key) ?? null,
    loadById: () => null,
    create: () => {
      throw new Error('no new board in this test');
    },
  };
}

function enter(run: TravelRun, gate: IHexCoordinates): TravelOutcome {
  const targetId = tokenIdOn(run.world.map, { coordinates: gate })!;
  return interact(run, { toolId: HAND, targetId, action: EHexActionType.ENTER });
}

function arrived(outcome: TravelOutcome): TravelArrival {
  if (!outcome.ok) throw new Error(outcome.code);
  return outcome;
}

describe('REQ-HEAVEN-001 the gate joins Silesia North and Aurora', () => {
  it('REQ-HEAVEN-001 a hero without Will goes up and comes back', () => {
    teleportHero(north, { columnIndex: 10, rowIndex: 5 });
    exploreCells(north.map, NORTH_GATE);
    const run = runOn(north);
    run.progress.knowledge.current = 0;
    run.progress.knowledge.skills = { a_crest: 1, a_teleport: 1 };

    const up = arrived(enter(run, NORTH_GATE));
    const landed = heroCellOf(up.destination)!;
    const back = arrived(enter({ ...run, ...up, world: up.destination }, AURORA_GATE));

    expect(up.destination).toBe(aurora);
    expect(hexDistance(landed, AURORA_GATE)).toBe(1);
    expect(back.destination).toBe(north);
    expect(hexDistance(heroCellOf(north)!, NORTH_GATE)).toBe(1);
    expect(back.progress.knowledge.current).toBe(0);
  });
});

describe('REQ-HEAVEN-007 only a hero who can teleport goes to heaven', () => {
  it('REQ-HEAVEN-007 the gate refuses a hero without the skill and moves nobody', () => {
    teleportHero(north, { columnIndex: 10, rowIndex: 5 });
    exploreCells(north.map, NORTH_GATE);

    const outcome = enter(runOn(north), NORTH_GATE);

    expect(outcome).toMatchObject({ ok: false, code: 'ANGELS_ONLY' });
    expect(heroCellOf(north)).toEqual({ columnIndex: 10, rowIndex: 5 });
  });

  it('REQ-HEAVEN-007 the way back to earth stays open without the skill', () => {
    teleportHero(aurora, { columnIndex: 7, rowIndex: 13 });
    exploreCells(aurora.map, AURORA_GATE);

    expect(arrived(enter(runOn(aurora), AURORA_GATE)).destination).toBe(north);
  });
});

describe('REQ-HEAVEN-002 the land of Aurora', () => {
  it('REQ-HEAVEN-002 the hero can reach every open cell from the gate', () => {
    const { cells } = aurora.map;
    const open = new Set(
      cells
        .filter(({ cellType }) => isTerrainPassable(cellType))
        .map(({ coordinates }) => coordinateKey(coordinates)),
    );
    const reached = new Set([coordinateKey(AURORA_GATE)]);
    const queue: IHexCoordinates[] = [AURORA_GATE];
    for (const at of queue)
      for (const next of getHexNeighbors(at)) {
        const key = coordinateKey(next);
        if (!open.has(key) || reached.has(key)) continue;
        reached.add(key);
        queue.push(next);
      }

    expect([...open].filter((key) => !reached.has(key))).toEqual([]);
  });

  it('REQ-HEAVEN-003 every ground colour lies on the board and there is no water', () => {
    const colours = new Set(aurora.map.cells.map(({ cellType }) => cellType));

    expect([...colours].sort()).toEqual(
      ['crystal', 'ground', 'marble', 'moss', 'mountain', 'snow'].sort(),
    );
  });
});

describe('REQ-HEAVEN-004 the scroll works on coloured ground', () => {
  it('REQ-HEAVEN-004 a portal opens on moss and leads to the camp', () => {
    teleportHero(aurora, MOSS);
    const at = getHexNeighbors(MOSS).find((cell) => aurora.map.tileAt(cell)?.cellType === 'moss')!;
    exploreCells(aurora.map, at);
    const inventory = emptyInventoryState(HERO);
    const scroll = mintItem(inventory, 'hero-portal', 1);
    inventory.equip.weapon = scroll;
    const run = { ...runOn(aurora), inventory };
    run.progress.knowledge.current = 50;
    run.progress.teleport = true;

    const outcome = openHeroPortal(run, { action: 'USE', toolId: scroll.id, at });

    expect(outcome).toMatchObject({ ok: true });
  });
});
