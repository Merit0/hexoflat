import { runOf } from '../chests/chest-test-setup';
import type { PortalSwitch, ProgressState } from '../aggregates/progress-state';
import { drawnTokenChoiceOf, switchPortals } from '../aggregates/switch-portals';
import { EHexActionType, type ToolAction } from '../enums/hex-action-type';
import { mintItem } from '../inventory/inventory-state';
import type { LocationKey } from '../registry/location-key';
import { take } from '../token-interaction/back-face-test-setup';
import { applied } from '../token-interaction/harvest-play-test-setup';
import { harvest, holdTool } from '../token-interaction/harvest-test-setup';
import { interact } from '../token-interaction/interact';
import { seedShowing } from '../token-interaction/production-harvest-test-setup';
import { arrived } from '../token-interaction/secret-cave-test-setup';
import { parseCoordinateKey } from '../utils/hex-utils';
import { HERO } from '../world/drawn-token-test-setup';
import { exploreCells } from '../world/exploration-test-setup';
import { GameBoards } from '../world/game-boards';
import { productionGame } from '../world/game-boards-test-setup';
import { createServerWorldWithoutHero, teleportHero } from '../world/hero-presence-test-setup';
import { NO_GEAR } from '../world/hero-sight-test-setup';
import { openBoard } from '../world/open-board';
import { storedBoardOf } from '../world/saved-board-test-setup';
import type { ServerWorld } from '../world/server-world';
import { tokenIdOn } from '../world/token-commands';
import { withTokensLaidOut } from '../world/token-layout';
import type { TravelRun } from '../world/travel-types';
import { expireHeroPortal, openHeroPortal } from './interaction';
import { endpointOn } from './state';

const HAND = `${HERO}:hand:shield`;

interface GateSpot {
  readonly cell: string;
  readonly beside: string;
  readonly gate: string;
  readonly tool: 'axe' | 'pickaxe';
  readonly action: ToolAction;
  readonly outcome: string;
}

export const CAMP_GATE: GateSpot = {
  cell: '9:5',
  beside: '9:6',
  gate: 'camping-entrance',
  tool: 'axe',
  action: EHexActionType.CUT,
  outcome: 'wooden-log',
};
export const CAVE_GATE: GateSpot = {
  cell: '10:3',
  beside: '11:3',
  gate: 'cave-entrance',
  tool: 'pickaxe',
  action: EHexActionType.MINE,
  outcome: 'stone',
};

function runOn(
  world: ServerWorld,
  boards: readonly ServerWorld[],
  carried: Partial<TravelRun>,
): TravelRun {
  return {
    ...runOf(world),
    ...carried,
    world,
    game: GameBoards.ofBoard(world.map),
    loadStored: (key) => boards.find(({ locationKey }) => locationKey === key) ?? null,
    loadById: (id) => boards.find(({ map }) => map.id === id) ?? null,
    create: () => {
      throw new Error('no new board in this test');
    },
  };
}

export const boardIn = (run: TravelRun, key: LocationKey) => run.loadStored(key)!;

export function reloaded(run: TravelRun): TravelRun {
  const game = productionGame();
  game.croupier.restoreTokenSerial(run.game.croupier.nextTokenSerial);
  const choice = drawnTokenChoiceOf(run.progress);
  const [camp, silesia] = (['camping', 'silesia'] as const).map((key) =>
    withTokensLaidOut(
      openBoard(
        { kind: 'STORED', ...storedBoardOf(boardIn(run, key)) },
        { heroId: HERO, sight: NO_GEAR, game },
      ),
      choice,
    ),
  );
  const world = run.world.locationKey === 'camping' ? camp : silesia;
  return runOn(world, [camp, silesia], run);
}

export const withPortals = (run: TravelRun, portals: PortalSwitch): TravelRun =>
  reloaded({
    ...run,
    progress: switchPortals(run.progress, portals).changed.progress ?? run.progress,
  });

const tokenAt = ({ map }: ServerWorld, cell: string) =>
  tokenIdOn(map, { coordinates: parseCoordinateKey(cell) })!;

export function heroBesideReplacement({ cell, beside, outcome }: GateSpot): TravelRun {
  const game = productionGame();
  const [camp, silesia] = (['camping', 'silesia'] as const).map((key) =>
    withTokensLaidOut(
      createServerWorldWithoutHero(key, key, 'seed', HERO, NO_GEAR, game),
      'REPLACEMENT',
    ),
  );
  const worldSeed = seedShowing(silesia, tokenAt(silesia, cell), outcome);
  const world = { ...silesia, worldSeed };
  exploreCells(world.map, parseCoordinateKey(cell));
  exploreCells(camp.map, parseCoordinateKey('7:4'));
  teleportHero(world, parseCoordinateKey(beside));
  const run = runOn(world, [camp, world], {});
  const progress: ProgressState = { ...run.progress, portals: 'OFF', teleport: true };
  return { ...run, progress };
}

export function withReplacementTaken(spot: GateSpot): TravelRun {
  const run = heroBesideReplacement(spot);
  const targetId = tokenAt(run.world, spot.cell);
  const toolId = holdTool(run.inventory, spot.tool, 'weapon');
  const harvested = { ...run, ...applied(harvest(run, toolId, targetId, spot.action)) };
  const taken = applied(take(harvested, targetId, HAND));
  return reloaded({ ...harvested, ...taken });
}

export function withPairOnGateCell(spot: GateSpot): TravelRun {
  const run = withReplacementTaken(spot);
  const inventory = structuredClone(run.inventory);
  const scroll = mintItem(inventory, 'hero-portal', 1);
  inventory.equip.weapon = scroll;
  const use = { action: 'USE', toolId: scroll.id, at: parseCoordinateKey(spot.cell) } as const;
  const opened = applied(openHeroPortal({ ...run, inventory }, use));
  return withPortals(reloaded({ ...run, ...opened }), 'ON');
}

function entered(run: TravelRun, targetId: string): TravelRun {
  const arrival = arrived(interact(run, { toolId: HAND, targetId, action: EHexActionType.ENTER }));
  const { destination, progress, inventory } = arrival;
  return { ...run, world: destination, progress, inventory };
}

export function throughPair(run: TravelRun): TravelRun {
  return entered(run, endpointOn(run.progress.heroPortal!, run.world.map.id)!.tokenId);
}

export function throughHomelandGate(run: TravelRun): TravelRun {
  teleportHero(run.world, parseCoordinateKey('7:5'));
  return entered(run, tokenAt(run.world, '7:4'));
}

export function withPairExpired(run: TravelRun): TravelRun {
  const { origin, expiresAt } = run.progress.heroPortal!;
  return { ...run, ...applied(expireHeroPortal({ ...run, now: expiresAt }, origin.tokenId)) };
}
