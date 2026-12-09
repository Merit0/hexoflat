import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import { GameBoards } from './game-boards';
import { heroToken, placeHero } from './hero-token';
import { moveToken, placeToken, removeToken, tokenOn } from './token-commands';

export interface HeroBoard {
  mapId: string;
  map: HexMapModel;
  heroCoordinates: IHexCoordinates | null;
}

function cellOf(map: HexMapModel, at: IHexCoordinates): HexTileModel | null {
  const key = coordinateKey(at);
  return map.tiles.find((tile) => coordinateKey(tile.coordinates) === key) ?? null;
}

function isHeroOn(map: HexMapModel, tile: HexTileModel, heroId?: string): boolean {
  const id = tile.actorTokenId;
  if (id === null) return false;
  if (heroId !== undefined) return id === heroId;
  return tokenOn(map, tile, 'ACTOR')?.hexobjectKey === HEXOBJECT_KEYS.HERO;
}

export function heroTileOn(map: HexMapModel, heroId?: string): HexTileModel | null {
  return map.tiles.find((tile) => isHeroOn(map, tile, heroId)) ?? null;
}

export function heroCellOf(board: HeroBoard, heroId?: string): IHexCoordinates | null {
  const tile = heroTileOn(board.map, heroId);
  return tile ? { ...tile.coordinates } : null;
}

export function returnHexOf(board: HeroBoard): IHexCoordinates | null {
  return board.heroCoordinates && { ...board.heroCoordinates };
}

function loadedGameOf(board: HeroBoard): GameBoards | null {
  const game = GameBoards.ofBoard(board.map);
  return game.boardOf(board.mapId) === board.map ? game : null;
}

function freshHero(board: HeroBoard, heroId: string): THexobject | null {
  const game = loadedGameOf(board);
  return game && game.tokenById(heroId) === null ? heroToken(heroId) : null;
}

export function seatHero(board: HeroBoard, heroId: string): void {
  const at = board.heroCoordinates;
  if (!at || heroTileOn(board.map, heroId) || cellOf(board.map, at)?.actorTokenId !== null) return;
  const hero = freshHero(board, heroId);
  if (hero) placeHero('CROUPIER', GameBoards.ofBoard(board.map), board.mapId, at, hero);
}

export function standHeroAt(board: HeroBoard, heroId: string, at: IHexCoordinates | null): void {
  const game = loadedGameOf(board);
  if (!at || !game || game.tokenById(heroId) !== null) return;
  placeHero('CROUPIER', game, board.mapId, at, heroToken(heroId));
  board.heroCoordinates = { ...at };
}

export function stepHero(board: HeroBoard, heroId: string, to: IHexCoordinates): void {
  const from = heroTileOn(board.map, heroId);
  const target = cellOf(board.map, to);
  if (from && target && from !== target)
    moveToken(
      'PLAYER',
      board.map,
      { tile: from, layer: 'ACTOR' },
      { tile: target, layer: 'ACTOR' },
    );
  board.heroCoordinates = { ...to };
}

export function liftHero(board: HeroBoard, heroId: string): THexobject | null {
  const tile = heroTileOn(board.map, heroId);
  return tile ? removeToken('CROUPIER', board.map, tile, 'ACTOR') : null;
}

export function placeHeroOn(board: HeroBoard, hero: THexobject): void {
  const target = board.heroCoordinates && cellOf(board.map, board.heroCoordinates);
  if (target) placeToken('CROUPIER', board.map, target, hero, 'ACTOR');
}

function liftFromGame(board: HeroBoard, heroId: string): THexobject | null {
  const game = GameBoards.ofBoard(board.map);
  const mapId = game.placedOn(heroId);
  const map = mapId === null ? null : game.boardOf(mapId);
  return map ? liftHero({ mapId: mapId!, map, heroCoordinates: null }, heroId) : null;
}

export function carryHero(
  from: HeroBoard,
  to: HeroBoard,
  heroId: string,
  at: IHexCoordinates,
): void {
  const target = cellOf(to.map, at);
  const standing = heroTileOn(to.map, heroId);
  to.heroCoordinates = { ...at };
  if (!target || (standing && standing === target)) return;
  const lifted = from.map === to.map ? null : liftHero(from, heroId);
  const held = liftHero(to, heroId) ?? liftFromGame(to, heroId);
  const hero = lifted ?? held ?? freshHero(to, heroId);
  if (hero && GameBoards.ofBoard(to.map).tokenById(heroId) === null)
    placeToken('CROUPIER', to.map, target, hero, 'ACTOR');
}

export function relocateHero(board: HeroBoard, at: IHexCoordinates): void {
  const heroId = heroTileOn(board.map)?.actorTokenId;
  if (heroId) carryHero(board, board, heroId, at);
  else board.heroCoordinates = { ...at };
}
