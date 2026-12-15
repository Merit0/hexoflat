import { describe, expect, it } from 'vitest';
import { runBattlefieldPipeline } from '../battle/battlefield';
import { battleBoardMapId } from '../battle/battle-field';
import { CAMPING_BOARD } from '../content/boards/static/camping';
import { testGame } from '../world/game-boards-test-setup';
import { buildStaticBoard } from './build-static-board';
import { assertDrawnTokenIds, drawnTokenId } from './token-ids';

const BOARD = battleBoardMapId('drawn-ids');

describe('REQ-ID-04 drawn token ids are checked, never restamped', () => {
  it('REQ-ID-04 a battlefield and a static board already carry their drawn ids', () => {
    const { map } = runBattlefieldPipeline('crypt', 'drawn-ids', BOARD, testGame());
    const drawn = map.tiles.filter((tile) => tile.tokenId !== null);
    expect(drawn.length).toBeGreaterThan(0);
    for (const tile of drawn) expect(tile.tokenId).toBe(drawnTokenId(BOARD, tile.coordinates));
    expect(() => buildStaticBoard(CAMPING_BOARD, undefined, testGame())).not.toThrow();
  });

  it('REQ-ID-04 a token id that does not match its drawn cell throws', () => {
    const { map } = runBattlefieldPipeline('crypt', 'drawn-ids', BOARD, testGame());
    expect(() => assertDrawnTokenIds(map, BOARD)).not.toThrow();
    expect(() => assertDrawnTokenIds(map, battleBoardMapId('other'))).toThrow(
      /holds token "battle:drawn-ids:\d+:\d+" where "battle:other:\d+:\d+" is drawn/,
    );
  });
});
