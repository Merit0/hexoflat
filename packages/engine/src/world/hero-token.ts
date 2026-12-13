import type { THexobject } from '../abstraction/hexobject-abstraction';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { BoardNotLoadedError } from '../map/models/board-token-store';
import type HexMapModel from '../map/models/hex-map-model';
import type { HexTileModel } from '../map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { coordinateKey } from '../utils/hex-utils';
import type { GameBoards } from './game-boards';
import { placeToken, removeToken, TokenCommandError } from './token-commands';
import type { TokenActor } from './token-events';

export interface HeroSpot {
  mapId: string;
  map: HexMapModel;
  tile: HexTileModel;
  layer: 'ACTOR' | 'TOP';
}

export function heroToken(heroId: string): THexobject {
  return HexObjectFactory.create(heroId, HEXOBJECT_KEYS.HERO);
}

function loadedBoard(game: GameBoards, mapId: string): HexMapModel {
  const map = game.boardOf(mapId);
  if (!map) throw new BoardNotLoadedError();
  return map;
}

function cellOf(map: HexMapModel, at: IHexCoordinates): HexTileModel {
  const key = coordinateKey(at);
  const tile = map.tiles.find((one) => coordinateKey(one.coordinates) === key);
  if (!tile) throw new TokenCommandError('TOKEN_MISSING', `no cell ${key} on ${map.name}`);
  return tile;
}

function freeActorCell(map: HexMapModel, at: IHexCoordinates): HexTileModel {
  const tile = cellOf(map, at);
  if (tile.actorTokenId !== null)
    throw new TokenCommandError('TOKEN_CELL_TAKEN', `ACTOR of ${coordinateKey(at)} is taken`);
  return tile;
}

export function heroSpotOf(game: GameBoards, heroId: string): HeroSpot | null {
  const mapId = game.placedOn(heroId);
  if (mapId === null) return null;
  const map = loadedBoard(game, mapId);
  const actor = map.tiles.find((tile) => tile.actorTokenId === heroId);
  if (actor) return { mapId, map, tile: actor, layer: 'ACTOR' };
  if (!game.tokenById(heroId)?.battleParticipant?.killed) return null;
  const remains = map.tiles.find((tile) => tile.tokenId === heroId);
  return remains ? { mapId, map, tile: remains, layer: 'TOP' } : null;
}

export function placeHero(
  actor: TokenActor,
  game: GameBoards,
  mapId: string,
  at: IHexCoordinates,
  hero: THexobject,
): void {
  const map = loadedBoard(game, mapId);
  const tile = freeActorCell(map, at);
  if (heroSpotOf(game, hero.id))
    throw new TokenCommandError('TOKEN_CELL_TAKEN', `hero ${hero.id} already stands on a board`);
  placeToken(actor, map, tile, hero, 'ACTOR');
}

export function removeHero(actor: TokenActor, game: GameBoards, heroId: string): THexobject | null {
  const spot = heroSpotOf(game, heroId);
  if (!spot) return null;
  return removeToken(actor, spot.map, spot.tile, spot.layer);
}

export function transferHero(
  actor: TokenActor,
  game: GameBoards,
  heroId: string,
  toMapId: string,
  at: IHexCoordinates,
): THexobject {
  const spot = heroSpotOf(game, heroId);
  if (!spot) throw new TokenCommandError('TOKEN_MISSING', `hero ${heroId} stands on no board`);
  const map = loadedBoard(game, toMapId);
  const target = freeActorCell(map, at);
  const hero = removeToken(actor, spot.map, spot.tile, spot.layer)!;
  placeToken(actor, map, target, hero, 'ACTOR');
  return hero;
}
