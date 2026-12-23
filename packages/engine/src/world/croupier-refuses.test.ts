import { savedBoardOf } from './saved-board-test-setup';
import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { NO_GEAR } from './hero-sight-test-setup';
import type HexMapModel from '../map/models/hex-map-model';
import { installQuestEntrances } from '../quests/world-entrances';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { GameBoards } from './game-boards';
import { productionGame } from './game-boards-test-setup';
import { createServerWorld } from './hero-presence-test-setup';
import { SaveDocumentInvalidError } from './save-document-error';
import { deserializeWorldDocument } from './static-board-document';
import { tokensOnBoard } from './token-commands';

const HERO = 'hero-1';

function heldTokens(game: GameBoards, map: HexMapModel) {
  return {
    board: tokensOnBoard(map).map(({ id }) => id),
    registry: game.tokens.ids(),
    placed: game.tokenEvents
      .peek()
      .filter(({ type }) => type === 'TOKEN_PLACED')
      .map(({ payload }) => payload.tokenId),
  };
}

const ONLY_THE_HERO = { board: [HERO], registry: [HERO], placed: [HERO] };

function productionWorld(locationKey: 'silesia' | 'cave' = 'cave') {
  const game = productionGame();
  const world = createServerWorld(locationKey, `${locationKey}-map`, 'seed', HERO, NO_GEAR, game);
  return { game, world };
}

describe('BE-0a the croupier refuses world tokens of every disabled kind', () => {
  it('C1-1 a quest entrance places no marker on the board', () => {
    const { game, world } = productionWorld('silesia');
    const progress = emptyProgressState(HERO);
    progress.quests.active.push({ questId: 'seeker-1', progress: 0, state: 'active' });

    installQuestEntrances(world, progress);

    expect(heldTokens(game, world.map)).toEqual(ONLY_THE_HERO);
  });
});

describe('BE-0a an unknown field on a saved cell places nothing', () => {
  it('B5 a saved document whose cell holds an object fails as an invalid save', () => {
    const { world } = productionWorld();
    const saved = savedBoardOf(world);
    const document = saved.document as { board: { cells: Record<string, object> } };
    const [key] = Object.keys(document.board.cells);
    document.board.cells[key] = {
      ...document.board.cells[key],
      hexobject: { hexobjectKey: HEXOBJECT_KEYS.TREE },
    };

    const load = () => deserializeWorldDocument(saved, { sight: NO_GEAR, game: productionGame() });

    expect(load).toThrow(SaveDocumentInvalidError);
  });
});
