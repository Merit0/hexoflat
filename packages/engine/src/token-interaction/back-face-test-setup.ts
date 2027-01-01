import { runOf, snapshotOf } from '../chests/chest-test-setup';
import { EHexActionType } from '../enums/hex-action-type';
import { parseCoordinateKey } from '../utils/hex-utils';
import { projectWorldSnapshot } from '../world/client-projection';
import { silesia } from '../world/drawn-token-test-setup';
import { exploreCells } from '../world/exploration-test-setup';
import { croupierOf, GameBoards } from '../world/game-boards';
import { teleportHero } from '../world/hero-presence-test-setup';
import { clientWorldSnapshotSchema, type ServerWorld } from '../world/server-world';
import { tokenOnBoard } from '../world/token-commands';
import type { TravelRun } from '../world/travel-types';
import type { WorldRun } from '../world/world-commands';
import { HERO } from '../world/drawn-token-test-setup';
import { actOnToken, interact } from './interact';

export const HAND = `${HERO}:hand:weapon`;
export const SCHEME = 'silesia-cave-north';

export function besideCell(cell: string, beside: string, world = silesia()): ServerWorld {
  exploreCells(world.map, parseCoordinateKey(cell));
  teleportHero(world, parseCoordinateKey(beside));
  return world;
}

export function travelRun(world: ServerWorld, overrides: Partial<WorldRun> = {}): TravelRun {
  return {
    ...runOf(world, overrides),
    game: GameBoards.ofBoard(world.map),
    loadStored: (key) => (key === world.locationKey ? world : null),
    loadById: (id) => (id === world.map.id ? world : null),
    create: () => {
      throw new Error('no new board in this test');
    },
  };
}

export const take = (run: WorldRun, targetId: string, toolId = HAND) =>
  actOnToken(run, { toolId, targetId, action: EHexActionType.TAKE });
export const enter = (run: TravelRun, targetId: string) =>
  interact(run, { toolId: HAND, targetId, action: EHexActionType.ENTER });

export function writeScheme({ map }: ServerWorld, id: string, delveProfileId: string): void {
  const token = tokenOnBoard(map, id)!;
  const back = { construction: { delveProfileId } };
  croupierOf(map).changeTokenState(map, id, { ...token, twoSided: { ...token.twoSided!, back } });
}

export function viewOf(world: ServerWorld, id: string) {
  const sent: unknown = JSON.parse(JSON.stringify(projectWorldSnapshot(world, 'PLAYER', [])));
  return clientWorldSnapshotSchema.parse(sent).tokens.find((token) => token.id === id);
}

export const actionsOf = (world: ServerWorld, id: string) => [
  ...new Set(viewOf(world, id)?.options.map(({ action }) => action)),
];

export const stateOf = (run: WorldRun) => ({
  board: snapshotOf(run.world),
  inventory: JSON.stringify(run.inventory),
  progress: JSON.stringify(run.progress),
  events: GameBoards.ofBoard(run.world.map).tokenEvents.peek(),
});
