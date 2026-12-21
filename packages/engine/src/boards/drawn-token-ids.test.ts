import { describe, expect, it } from 'vitest';
import { runBattlefieldPipeline } from '../battle/battlefield';
import { battleBoardMapId } from '../battle/battle-field';
import { CAMPING_BOARD } from '../content/boards/static/camping';
import { testGame } from '../world/game-boards-test-setup';
import { buildStaticBoard } from './build-static-board';
import { assertDrawnTokenIds } from './drawn-token-ids';
import { drawnTokenId } from './token-ids';
import { tokenIdOn } from '../world/token-commands';

const BOARD = battleBoardMapId('drawn-ids');

describe('REQ-ID-04 drawn token ids are checked, never restamped', () => {
  it.skip('REQ-ID-04 a battlefield and a static board already carry their drawn ids @needs-tokens:drawn', () => {
    const { map } = runBattlefieldPipeline('crypt', 'drawn-ids', BOARD, testGame());
    const drawn = map.tiles.filter((tile) => tokenIdOn(map, tile) !== null);
    expect(drawn.length).toBeGreaterThan(0);
    for (const tile of drawn)
      expect(tokenIdOn(map, tile)).toBe(drawnTokenId(BOARD, tile.coordinates));
    expect(() => buildStaticBoard(CAMPING_BOARD, undefined, testGame())).not.toThrow();
  });

  it.skip('REQ-ID-04 a token id that does not match its drawn cell throws @needs-tokens:drawn', () => {
    const { map } = runBattlefieldPipeline('crypt', 'drawn-ids', BOARD, testGame());
    expect(() => assertDrawnTokenIds(map, BOARD)).not.toThrow();
    expect(() => assertDrawnTokenIds(map, battleBoardMapId('other'))).toThrow(
      /holds token "battle:drawn-ids:\d+:\d+" where "battle:other:\d+:\d+" is drawn/,
    );
  });
});
