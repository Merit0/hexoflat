import type { THexobject } from '../abstraction/hexobject-abstraction';
import { parseCoordinateKey } from '../utils/hex-utils';
import { explorerOf, GameBoards } from './game-boards';
import { testGame } from './game-boards-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import type { SavedBoard } from './saved-board';
import type { ServerWorld } from './server-world';
import { hydrateToken } from './hydrate-token';
import { deserializeWorldDocument, serializeWorldDocument } from './static-board-document';
import type { DrawnTokenChange } from './drawn-token-changes';
import { drawnChangesToSave, stacksToSave } from './token-layout';
import { savedTokenOf, savedTokenSchema } from './token-state';

export function savedBoardOf(world: ServerWorld): SavedBoard {
  const stacks = [...GameBoards.ofBoard(world.map).tokens.stacksOn(world.map)].map(
    ([at, tokens]) => ({ at: parseCoordinateKey(at), tokens: tokens as THexobject[] }),
  );
  return structuredClone({
    document: serializeWorldDocument(world),
    stacks,
    explored: explorerOf(world.map).exploredKeys(),
    drawnChanges: [],
  });
}

export function reloadedWorld(world: ServerWorld, game: GameBoards = testGame()): ServerWorld {
  return deserializeWorldDocument(savedBoardOf(world), { sight: NO_GEAR, game });
}

export function storedBoardOf(world: ServerWorld): SavedBoard {
  const { document, explored } = savedBoardOf(world);
  const stacks = stacksToSave(world).map(({ at, tokens }) => ({
    at,
    tokens: tokens.map((token) =>
      hydrateToken(savedTokenSchema.parse(JSON.parse(JSON.stringify(savedTokenOf(token))))),
    ),
  }));
  const drawnChanges = JSON.parse(
    JSON.stringify(drawnChangesToSave(world.map) ?? []),
  ) as DrawnTokenChange[];
  return {
    document: JSON.parse(JSON.stringify(document)) as unknown,
    stacks,
    explored,
    drawnChanges,
  };
}
