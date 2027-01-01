import { describe, expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { BoardExplorer } from './board-explorer';
import { HeroSightUnknownError } from './exploration';
import { explorerOf } from './game-boards';
import { testBoard, testGame } from './game-boards-test-setup';
import { fogInventory, NO_GEAR } from './hero-sight-test-setup';
import { moveHero } from './hero-presence';
import { createServerWorld, takeHeroAway, teleportHero } from './hero-presence-test-setup';

const HERO = 'hero-1';
const CENTRE = { columnIndex: 5, rowIndex: 5 };
const NEXT = { columnIndex: 6, rowIndex: 5 };
const FAR = { columnIndex: 0, rowIndex: 0 };

function emptyBoard(id = 'explored') {
  const game = testGame();
  const map = testBoard({ id, width: 11, height: 11 }, game);
  return { game, map };
}

describe('REQ-EXPLORE-01 reveal is the only way to explore a cell', () => {
  it('REQ-EXPLORE-01 a new explorer knows no cell', () => {
    expect(new BoardExplorer().isExplored(CENTRE)).toBe(false);
  });

  it('REQ-EXPLORE-01 a revealed cell is explored', () => {
    const explorer = new BoardExplorer();
    explorer.reveal([CENTRE], 'step');
    expect(explorer.isExplored(CENTRE)).toBe(true);
  });

  it('REQ-EXPLORE-01 a reveal keeps its reason and only the cells that were hidden', () => {
    const explorer = new BoardExplorer();
    explorer.reveal([CENTRE], 'arrival');
    const { revealCount } = explorer;
    explorer.reveal([CENTRE, NEXT], 'step');
    expect(explorer.revealsSince(revealCount)).toEqual([{ reason: 'step', cells: [NEXT] }]);
  });

  it('REQ-EXPLORE-01 a reveal of explored cells records nothing', () => {
    const explorer = new BoardExplorer();
    explorer.reveal([CENTRE], 'arrival');
    const { revealCount } = explorer;
    explorer.reveal([CENTRE], 'step');
    expect(explorer.revealsSince(revealCount)).toEqual([]);
  });
});

describe('REQ-EXPLORE-02 the explorer follows the hero token', () => {
  it('REQ-EXPLORE-02 a placed hero explores the cell and its neighbours as an arrival', () => {
    const { map } = emptyBoard();
    moveHero({ map }, { id: HERO, sight: NO_GEAR }, CENTRE);
    expect(explorerOf(map).exploredKeys()).toHaveLength(7);
    expect(explorerOf(map).revealsSince(0)).toMatchObject([{ reason: 'arrival' }]);
  });

  it('REQ-EXPLORE-02 a moved hero explores as a step', () => {
    const { map } = emptyBoard();
    teleportHero({ map }, CENTRE);
    const { revealCount } = explorerOf(map);
    teleportHero({ map }, NEXT);
    expect(explorerOf(map).revealsSince(revealCount)).toMatchObject([{ reason: 'step' }]);
  });

  it('REQ-EXPLORE-02 the sight of the equipped hero sets the radius', () => {
    const { map } = emptyBoard();
    teleportHero({ map }, CENTRE, fogInventory(2));
    expect(explorerOf(map).exploredKeys()).toHaveLength(37);
  });

  it('REQ-EXPLORE-02 another token explores nothing', () => {
    const { game, map } = emptyBoard();
    game.croupier.placeToken(
      map,
      CENTRE,
      HexObjectFactory.create('boulder', HEXOBJECT_KEYS.BOULDER),
    );
    expect(explorerOf(map).exploredKeys()).toEqual([]);
  });

  it('REQ-EXPLORE-02 a hero whose sight the game does not know is an error', () => {
    const { game, map } = emptyBoard();
    expect(() => game.croupier.placeHero(map, CENTRE, HERO)).toThrow(HeroSightUnknownError);
  });
});

describe('REQ-EXPLORE-03 explored cells belong to one board of one game and stay explored', () => {
  it('REQ-EXPLORE-03 a cell stays explored after the hero leaves the board', () => {
    const world = createServerWorld('silesia', 'left', 'seed', HERO, NO_GEAR, testGame());
    const before = explorerOf(world.map).exploredKeys();
    takeHeroAway(world);
    expect(explorerOf(world.map).exploredKeys()).toEqual(before);
  });

  it('REQ-EXPLORE-03 two heroes on one board share its explored cells', () => {
    const { map } = emptyBoard();
    moveHero({ map }, { id: HERO, sight: NO_GEAR }, CENTRE);
    moveHero({ map }, { id: 'hero-2', sight: NO_GEAR }, FAR);
    expect(explorerOf(map).isExplored(CENTRE)).toBe(true);
    expect(explorerOf(map).isExplored(FAR)).toBe(true);
  });

  it('REQ-EXPLORE-03 a hero on one board explores nothing on another board', () => {
    const { game, map } = emptyBoard();
    const other = testBoard({ id: 'other', width: 11, height: 11 }, game);
    moveHero({ map }, { id: HERO, sight: NO_GEAR }, CENTRE);
    expect(explorerOf(other).exploredKeys()).toEqual([]);
  });

  it('REQ-EXPLORE-03 a board loaded into another game keeps its explored cells', () => {
    const { map } = emptyBoard();
    teleportHero({ map }, CENTRE);
    const before = explorerOf(map).exploredKeys();
    testGame().load({ map });
    expect(explorerOf(map).exploredKeys()).toEqual(before);
  });
});
