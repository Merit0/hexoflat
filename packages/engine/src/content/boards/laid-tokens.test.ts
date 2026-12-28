import { describe, expect, it } from 'vitest';
import type { LocationKey } from '../../registry/location-key';
import { coordinateKey } from '../../utils/hex-utils';
import { GameBoards } from '../../world/game-boards';
import { productionGame } from '../../world/game-boards-test-setup';
import { createServerWorld } from '../../world/hero-presence-test-setup';
import { NO_GEAR } from '../../world/hero-sight-test-setup';
import { tokensOnBoard } from '../../world/token-commands';
import { withTokensLaidOut, type DrawnTokenChoice } from '../../world/token-layout';

const HERO = 'hero-1';

function laidOn(board: LocationKey, choice: DrawnTokenChoice): string[] {
  const world = createServerWorld(board, `${board}-map`, 'seed', HERO, NO_GEAR, productionGame());
  const { map } = withTokensLaidOut(world, choice);
  const { tokens } = GameBoards.ofBoard(map);
  return tokensOnBoard(map)
    .filter(({ id }) => id !== HERO)
    .map(({ id, hexobjectKey }) => `${coordinateKey(tokens.placeOf(id)!.at)} ${hexobjectKey}`);
}

const BOARDS: readonly { board: LocationKey; drawn: string[]; replaced: string[] }[] = [
  { board: 'camping', drawn: ['7:4 homeland-gate'], replaced: ['7:4 tree'] },
  {
    board: 'silesia',
    drawn: ['10:3 cave-entrance', '9:5 camping-entrance'],
    replaced: ['10:3 rock', '9:5 tree'],
  },
  {
    board: 'silesia-north',
    drawn: ['10:4 heaven-portal', '13:11 cave-entrance'],
    replaced: ['10:4 rock', '13:11 rock'],
  },
  { board: 'silesia-west', drawn: [], replaced: [] },
  { board: 'silesia-east', drawn: [], replaced: [] },
  { board: 'silesia-south', drawn: ['11:3 cave-entrance'], replaced: ['11:3 rock'] },
  { board: 'aurora', drawn: ['7:14 heaven-portal'], replaced: ['7:14 rock'] },
];

describe('REQ-GATE-044 the tokens that lie on the real boards', () => {
  it.each(BOARDS)('REQ-GATE-044 $board holds only $drawn', ({ board, drawn }) => {
    expect(laidOn(board, 'DRAWN')).toEqual(drawn);
  });

  it.each(BOARDS)('REQ-GATE-044 $board with portals OFF holds only $replaced', (row) => {
    expect(laidOn(row.board, 'REPLACEMENT')).toEqual(row.replaced);
  });
});
