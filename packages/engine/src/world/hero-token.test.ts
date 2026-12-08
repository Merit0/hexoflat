import { describe, expect, it } from 'vitest';
import { EHexCollision } from '../abstraction/hexobject-abstraction';
import { canEnter, HERO_ARRIVAL } from '../boards/board-queries';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import HexMapModel from '../map/models/hex-map-model';
import { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { projectWorldForClient } from './client-projection';
import { HERO, inside, SEED } from './delve-world-test-setup';
import { GameBoards } from './game-boards';
import { testGame } from './game-boards-test-setup';
import { heroSpotOf, heroToken, placeHero, removeHero, transferHero } from './hero-token';
import { createServerWorld } from './open-board';
import { serializeWorld, type ServerWorld } from './server-world';
import { serializeWorldDocument } from './static-board-document';
import { diffTiles, snapshotTiles } from './tile-diff';
import { TokenCommandError, tokenOn } from './token-commands';

const HERO_ID = 'hero-actor-req';
const A = { columnIndex: 1, rowIndex: 1 };
const B = { columnIndex: 2, rowIndex: 1 };

function boardInto(game: GameBoards, mapId: string): HexMapModel {
  const map = new HexMapModel(game.tokens);
  map.name = mapId;
  map.tokenIds = { boardId: mapId, next: 1 };
  map.tiles = [A, B].map((coordinates) => {
    const tile = new HexTileModel();
    tile.coordinates = coordinates;
    tile.tileId = `${coordinates.columnIndex}:${coordinates.rowIndex}`;
    return tile;
  });
  game.load({ mapId, map });
  return map;
}

function twoBoards() {
  const game = testGame();
  const west = boardInto(game, 'west');
  const east = boardInto(game, 'east');
  return { game, west, east };
}

function codeOf(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof TokenCommandError ? error.code : String(error);
  }
}

const at = (map: HexMapModel, where: IHexCoordinates) =>
  map.tiles.find((tile) => tile.tileId === `${where.columnIndex}:${where.rowIndex}`)!;

describe('REQ-HERO-01 the hero token type', () => {
  it('REQ-HERO-01 is a content token with the hero sprite and collision NONE', () => {
    const hero = heroToken(HERO_ID);
    expect(hero).toMatchObject({
      id: HERO_ID,
      hexobjectKey: HEXOBJECT_KEYS.HERO,
      collision: EHexCollision.NONE,
      spritePath: '/hero-asssets/human-hex.png',
    });
  });
});

describe('REQ-HERO-02 the croupier places, transfers and removes the hero on the ACTOR layer', () => {
  it('REQ-HERO-02 placeHero puts the hero on ACTOR only and emits TOKEN_PLACED', () => {
    const { game, west } = twoBoards();
    const hero = heroToken(HERO_ID);
    placeHero('CROUPIER', game, 'west', A, hero);
    const cell = at(west, A);
    expect([cell.tokenId, cell.coveredTokenId, cell.actorTokenId]).toEqual([null, null, HERO_ID]);
    expect(tokenOn(west, cell, 'ACTOR')).toBe(hero);
    expect(west.tokens.ids('ACTOR')).toEqual([HERO_ID]);
    expect(west.tokens.ids('TOP')).toEqual([]);
    expect(game.placedOn(HERO_ID)).toBe('west');
    expect(game.tokenEvents.drain()).toEqual([
      {
        type: 'TOKEN_PLACED',
        payload: { actor: 'CROUPIER', tokenId: HERO_ID, boardId: 'west', at: A, layer: 'ACTOR' },
      },
    ]);
  });

  it('REQ-HERO-02 transferHero keeps the same instance and id: TOKEN_REMOVED, then TOKEN_PLACED', () => {
    const { game, west, east } = twoBoards();
    const hero = heroToken(HERO_ID);
    placeHero('CROUPIER', game, 'west', A, hero);
    game.tokenEvents.drain();
    const moved = transferHero('CROUPIER', game, HERO_ID, 'east', B);
    expect(moved).toBe(hero);
    expect(tokenOn(east, at(east, B), 'ACTOR')).toBe(hero);
    expect(game.tokenById(HERO_ID)).toBe(hero);
    expect(at(west, A).actorTokenId).toBeNull();
    expect(heroSpotOf(game, HERO_ID)?.mapId).toBe('east');
    expect(game.tokenEvents.drain()).toEqual([
      {
        type: 'TOKEN_REMOVED',
        payload: { actor: 'CROUPIER', tokenId: HERO_ID, boardId: 'west', at: A, layer: 'ACTOR' },
      },
      {
        type: 'TOKEN_PLACED',
        payload: { actor: 'CROUPIER', tokenId: HERO_ID, boardId: 'east', at: B, layer: 'ACTOR' },
      },
    ]);
  });

  it('REQ-HERO-02 removeHero takes the hero off with TOKEN_REMOVED; a second remove is a no-op', () => {
    const { game, west } = twoBoards();
    const hero = heroToken(HERO_ID);
    placeHero('CROUPIER', game, 'west', A, hero);
    game.tokenEvents.drain();
    expect(removeHero('CROUPIER', game, HERO_ID)).toBe(hero);
    expect(at(west, A).actorTokenId).toBeNull();
    expect(game.tokenById(HERO_ID)).toBeNull();
    expect(game.tokenEvents.drain().map(({ type }) => type)).toEqual(['TOKEN_REMOVED']);
    expect(removeHero('CROUPIER', game, HERO_ID)).toBeNull();
    expect(game.tokenEvents.size).toBe(0);
  });

  it.each(['PLAYER', 'AI'] as const)(
    'REQ-HERO-02 %s may not place, transfer or remove the hero (TOKEN_ACTOR_REFUSED, no change)',
    (actor) => {
      const { game, west, east } = twoBoards();
      const hero = heroToken(HERO_ID);
      expect(codeOf(() => placeHero(actor, game, 'west', A, hero))).toBe('TOKEN_ACTOR_REFUSED');
      expect(game.placedOn(HERO_ID)).toBeNull();
      placeHero('CROUPIER', game, 'west', A, hero);
      game.tokenEvents.drain();
      expect(codeOf(() => transferHero(actor, game, HERO_ID, 'east', B))).toBe(
        'TOKEN_ACTOR_REFUSED',
      );
      expect(codeOf(() => removeHero(actor, game, HERO_ID))).toBe('TOKEN_ACTOR_REFUSED');
      expect(at(west, A).actorTokenId).toBe(HERO_ID);
      expect(at(east, B).actorTokenId).toBeNull();
      expect(game.tokenEvents.size).toBe(0);
    },
  );

  it('REQ-HERO-02 a hero already on a board is not placed twice; a taken ACTOR cell refuses', () => {
    const { game, east } = twoBoards();
    const hero = heroToken(HERO_ID);
    placeHero('CROUPIER', game, 'west', A, hero);
    expect(codeOf(() => placeHero('CROUPIER', game, 'east', B, hero))).toBe('TOKEN_CELL_TAKEN');
    placeHero('CROUPIER', game, 'east', A, heroToken('other-hero'));
    game.tokenEvents.drain();
    expect(codeOf(() => transferHero('CROUPIER', game, HERO_ID, 'east', A))).toBe(
      'TOKEN_CELL_TAKEN',
    );
    expect(at(east, A).actorTokenId).toBe('other-hero');
    expect(game.placedOn(HERO_ID)).toBe('west');
    expect(game.tokenEvents.size).toBe(0);
  });

  it('REQ-HERO-02 the hero on ACTOR does not block the cell for standing', () => {
    const { game, west } = twoBoards();
    placeHero('CROUPIER', game, 'west', A, heroToken(HERO_ID));
    expect(canEnter(at(west, A), HERO_ARRIVAL)).toBe(true);
  });
});

function freeCell(world: ServerWorld): IHexCoordinates {
  const tile = world.map.tiles.find(
    (one) => one.tokenId === null && !one.movementBlocked && canEnter(one, HERO_ARRIVAL),
  );
  return { ...tile!.coordinates };
}

function heroOff(world: ServerWorld) {
  return {
    serialized: JSON.stringify(serializeWorld(world)),
    document: JSON.stringify(serializeWorldDocument(world)),
    projected: JSON.stringify(projectWorldForClient(serializeWorld(world), 'PLAYER')),
    whole: JSON.stringify(projectWorldForClient(serializeWorld(world), 'DEV_WHOLE_BOARD')),
  };
}

describe('REQ-HERO-04a the ACTOR layer never reaches a document, a diff or a projection', () => {
  const worlds = {
    static: () => createServerWorld('silesia', 'silesia-1', SEED, HERO, NO_GEAR, testGame()),
    delve: () => inside().run.world,
  };

  it.each(Object.keys(worlds) as (keyof typeof worlds)[])(
    'REQ-HERO-04a %s board: document, diff, projection and tile diffs are the same with the hero placed',
    (kind) => {
      const world = worlds[kind]();
      const game = GameBoards.ofBoard(world.map);
      const before = heroOff(world);
      const tiles = snapshotTiles(world.map);
      placeHero('CROUPIER', game, world.mapId, freeCell(world), heroToken(HERO_ID));
      expect(world.map.tiles.some((tile) => tile.actorTokenId === HERO_ID)).toBe(true);
      const after = heroOff(world);
      expect(after).toEqual(before);
      for (const text of Object.values(after)) expect(text).not.toContain(HERO_ID);
      expect(diffTiles(tiles, world.map)).toEqual([]);
      expect(snapshotTiles(world.map)).toEqual(tiles);
    },
  );
});
