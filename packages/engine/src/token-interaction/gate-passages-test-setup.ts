import { putObject, runOf } from '../chests/chest-test-setup';
import { EHexActionType } from '../enums/hex-action-type';
import { openHeroPortal } from '../hero-portal/interaction';
import { emptyInventoryState, mintItem } from '../inventory/inventory-state';
import type { SurfaceLocationKey } from '../registry/location-key';
import { coordinateKey, parseCoordinateKey } from '../utils/hex-utils';
import { canEnter, HERO_ARRIVAL } from '../world/cell-entry';
import { exploreCells } from '../world/exploration-test-setup';
import { GameBoards } from '../world/game-boards';
import { productionGame } from '../world/game-boards-test-setup';
import { createServerWorldWithoutHero, teleportHero } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { savedBoardOf } from '../world/saved-board-test-setup';
import type { ServerWorld } from '../world/server-world';
import { boardCellsWithTokens, tokenIdOn } from '../world/token-commands';
import { withTokensLaidOut } from '../world/token-layout';
import type { TravelArrival, TravelRun } from '../world/travel-types';
import { interact } from './interact';
import { arrived, exitOf, goInside, minedCave } from './secret-cave-test-setup';

const HERO = 'hero-1';
const HAND = `${HERO}:hand:weapon`;
const OTHER_HAND = `${HERO}:hand:shield`;
const CAVE = '10:3';
const BESIDE_CAVE = '11:3';

export interface Passage {
  readonly run: TravelRun;
  readonly targetId: string;
  readonly toolId: string;
  readonly destination: ServerWorld;
}

export const pass = ({ run, targetId, toolId }: Omit<Passage, 'destination'>) =>
  interact(run, { toolId, targetId, action: EHexActionType.ENTER });

export function runAfter(run: TravelRun, arrival: TravelArrival): TravelRun {
  const { destination, progress, inventory } = arrival;
  return { ...run, world: destination, progress, inventory };
}

const tokenAt = ({ map }: ServerWorld, cell: string) =>
  tokenIdOn(map, { coordinates: parseCoordinateKey(cell) })!;

function surface() {
  const game = productionGame();
  const open = (key: SurfaceLocationKey) =>
    withTokensLaidOut(createServerWorldWithoutHero(key, key, 'seed', HERO, NO_GEAR, game), 'DRAWN');
  const boards = [open('camping'), open('silesia')];
  const [camp, silesia] = boards;
  const runOn = (world: ServerWorld, beside: string): TravelRun => {
    teleportHero(world, parseCoordinateKey(beside));
    return {
      ...runOf(world),
      game,
      loadStored: (key) => boards.find(({ locationKey }) => locationKey === key) ?? null,
      loadById: (id) => boards.find(({ map }) => map.id === id) ?? null,
      create: () => {
        throw new Error('no new board in this test');
      },
    };
  };
  return { boards, camp, silesia, runOn };
}

function campGate(): Passage {
  const { camp, silesia, runOn } = surface();
  exploreCells(silesia.map, parseCoordinateKey('9:5'));
  const run = runOn(silesia, '9:6');
  return { run, targetId: tokenAt(silesia, '9:5'), toolId: HAND, destination: camp };
}

function silesiaGate(): Passage {
  const { camp, silesia, runOn } = surface();
  exploreCells(camp.map, parseCoordinateKey('7:4'));
  const run = runOn(camp, '7:5');
  return { run, targetId: tokenAt(camp, '7:4'), toolId: HAND, destination: silesia };
}

function visitedCave() {
  const { boards, silesia, runOn } = surface();
  exploreCells(silesia.map, parseCoordinateKey(CAVE));
  const outside = runOn(silesia, BESIDE_CAVE);
  const entrance = { targetId: tokenAt(silesia, CAVE), toolId: HAND };
  const inside = arrived(pass({ run: outside, ...entrance }));
  boards.push(inside.destination);
  return { silesia, outside, entrance, inside };
}

function heldCaveEntrance(): Passage {
  const { silesia, outside, entrance, inside } = visitedCave();
  teleportHero(silesia, parseCoordinateKey(BESIDE_CAVE));
  const { progress, destination } = inside;
  return { run: { ...outside, progress }, ...entrance, destination };
}

function caveExit(): Passage {
  const { silesia, outside, inside } = visitedCave();
  const targetId = exitOf(inside.destination).id;
  return { run: runAfter(outside, inside), targetId, toolId: HAND, destination: silesia };
}

function secretCaveExit(): Passage {
  const { world, top, mined } = minedCave(3);
  const { run } = goInside(world, top, mined.progress);
  return { run, targetId: exitOf(run.world).id, toolId: HAND, destination: world };
}

function heroPortal(): Passage {
  const { camp, silesia, runOn } = surface();
  const run = runOn(silesia, '9:6');
  const inventory = emptyInventoryState(HERO);
  const scroll = mintItem(inventory, 'hero-portal', 1);
  inventory.equip.weapon = scroll;
  run.progress.teleport = true;
  const use = { action: 'USE', toolId: scroll.id, at: parseCoordinateKey('9:7') } as const;
  const opened = openHeroPortal({ ...run, inventory }, use);
  if (!opened.ok) throw new Error(opened.code);
  const { progress } = opened;
  const targetId = progress.heroPortal!.origin.tokenId;
  return {
    run: { ...run, progress, inventory: opened.inventory },
    targetId,
    toolId: OTHER_HAND,
    destination: camp,
  };
}

function heroPortalBack(): Passage {
  const there = heroPortal();
  const run = runAfter(there.run, arrived(pass(there)));
  const targetId = run.progress.heroPortal!.camp.tokenId;
  return { run, targetId, toolId: OTHER_HAND, destination: there.run.world };
}

export const PASSAGES = {
  'the camp gate': campGate,
  'the Silesia gate': silesiaGate,
  'the entrance of a visited cave': heldCaveEntrance,
  'the cave exit': caveExit,
  'the exit of a secret cave': secretCaveExit,
  'the hero portal to the camp': heroPortal,
  'the hero portal back': heroPortalBack,
} as const;

export const PASSAGE_NAMES = Object.keys(PASSAGES) as (keyof typeof PASSAGES)[];

export function withFullHands(run: TravelRun): TravelRun {
  const inventory = structuredClone(run.inventory);
  inventory.equip.weapon = mintItem(inventory, 'axe', 1);
  inventory.equip.shield = mintItem(inventory, 'pickaxe', 1);
  return { ...run, inventory };
}

export function leaveNoFreeCell(world: ServerWorld, except?: string): void {
  const board = boardCellsWithTokens(world.map);
  world.map.cells
    .filter((cell) => canEnter(cell, HERO_ARRIVAL, board))
    .filter(({ coordinates }) => coordinateKey(coordinates) !== except)
    .forEach(({ coordinates }) => putObject(world, coordinates, 'boulder'));
}

export const wholeState = (run: TravelRun, destination: ServerWorld) =>
  structuredClone({
    boards: [run.world, destination].map((world) => ({
      saved: savedBoardOf(world),
      returnHex: world.returnHex,
    })),
    progress: run.progress,
    inventory: run.inventory,
    tokenEvents: GameBoards.ofBoard(run.world.map).tokenEvents.peek(),
    heroOn: GameBoards.ofBoard(run.world.map).placedOn(run.heroId),
  });
