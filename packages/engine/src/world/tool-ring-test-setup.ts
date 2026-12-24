import { runOf } from '../chests/chest-test-setup';
import { playerActor } from '../actors/actor-command';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import type { CellGeometry } from '../map/models/hex-tile-model';
import { getHexNeighbors } from '../utils/hex-utils';
import { HERO } from './delve-world-test-setup';
import { exploreBoard } from './exploration-test-setup';
import { GameBoards } from './game-boards';
import { testBoard, testGame } from './game-boards-test-setup';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { savedBoardOf } from './saved-board-test-setup';
import { tokensOnBoard } from './token-commands';
import { actInWorld, type WorldAction, type WorldRun } from './world-commands';

export const HAND = `${HERO}:hand:weapon`;
export const AXE = `${HERO}:axe:weapon`;
export const at = (columnIndex: number, rowIndex = 3) => ({ columnIndex, rowIndex });
export const CENTRE = at(3);
export const [FIRST, SECOND, THIRD] = getHexNeighbors(CENTRE);

export function scene(...drawn: CellGeometry[]): WorldRun {
  const world = createServerWorld('silesia', 'ring', 'ring-seed', HERO, NO_GEAR, testGame());
  world.map = testBoard({ id: 'ring', width: 7, height: 7, drawn });
  exploreBoard(world.map);
  teleportHero(world, CENTRE);
  const run = runOf(world);
  run.progress.knowledge.current = 50;
  GameBoards.ofBoard(world.map).tokenEvents.drain();
  return run;
}

const act = (run: WorldRun, action: WorldAction) =>
  actInWorld(run, { actor: playerActor(HERO), action });
export const put = (run: WorldRun, toolId: string, cell: IHexCoordinates) =>
  act(run, { kind: 'place-tool', toolId, cell });
export const takeBack = (run: WorldRun) => act(run, { kind: 'return-tool' });

export function ringOf(map: HexMapModel) {
  const { tokens } = GameBoards.ofBoard(map);
  return tokensOnBoard(map)
    .filter(({ id }) => id !== HERO && id.startsWith(`${HERO}:`))
    .map(({ id }) => ({ id, at: tokens.placeOf(id)!.at }));
}

export const eventsOf = ({ world }: WorldRun) =>
  GameBoards.ofBoard(world.map)
    .tokenEvents.drain()
    .map(({ type, payload }) => `${type} ${payload.tokenId}`);

export const stateOf = (run: WorldRun) =>
  structuredClone({
    saved: savedBoardOf(run.world),
    progress: run.progress,
    inventory: run.inventory,
  });
