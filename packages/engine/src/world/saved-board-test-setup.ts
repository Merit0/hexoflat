import { parseCoordinateKey } from '../utils/hex-utils';
import { explorerOf, GameBoards } from './game-boards';
import { testGame } from './game-boards-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import type { SavedBoard } from './saved-board';
import type { ServerWorld } from './server-world';
import { deserializeWorldDocument, serializeWorldDocument } from './static-board-document';

export function savedBoardOf(world: ServerWorld): SavedBoard {
  const registry = GameBoards.ofBoard(world.map).tokens;
  const stacks = [...registry.stacksOn(world.map)].flatMap(([at, tokens]) =>
    tokens.map((token) => ({
      at: parseCoordinateKey(at),
      level: registry.placeOf(token.id)!.level,
      tokens: [token],
    })),
  );
  return structuredClone({
    document: serializeWorldDocument(world),
    stacks,
    explored: explorerOf(world.map).exploredKeys(),
  });
}

export function reloadedWorld(world: ServerWorld, game: GameBoards = testGame()): ServerWorld {
  return deserializeWorldDocument(savedBoardOf(world), { sight: NO_GEAR, game });
}
