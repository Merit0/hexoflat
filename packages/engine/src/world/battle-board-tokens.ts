import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { BoardField } from '../boards/board-field';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { battleTokenKeyOfKind } from '../battle/battle-catalogue';
import type { LocationKey } from '../registry/location-key';
import { GameBoards } from './game-boards';
import { openBattleMap } from '../battle/battlefield';
import {
  moveToken,
  placeToken,
  removeToken,
  restoreToken,
  type TokenCell,
  tokenIdOn,
  tokenOn,
} from './token-commands';
import { carryHero, returnHexOf } from './hero-presence';
import type { ServerWorld } from './server-world';
import { battleTokenCell, bindBattleBoard, requiredBattleCell } from '../battle/participants';
import type { BattleCreatureView, BattleState } from '../battle/battle-state';
import { initializeParticipant } from '../battle/participants';

export interface BattleBoardOptions {
  game: GameBoards;
  locationKey: LocationKey;
  restoring?: boolean;
}

export function loadBattleBoard(
  state: BattleState,
  field: BoardField,
  creatures: (BattleCreatureView & { layer?: TokenCell['layer'] })[],
  options: BattleBoardOptions,
): void {
  const { game, restoring } = options;
  const { map } = openBattleMap(
    {
      kind: 'BATTLE',
      boardId: state.boardId,
      biome: state.placement?.biome ?? 'crypt',
      seed: state.seed,
      field,
    },
    game,
  );
  bindBattleBoard(
    state,
    game,
    map,
    creatures.map(({ id }) => id),
    field.tokens.map(({ id }) => id),
  );

  function put({ tile, layer }: TokenCell, token: THexobject) {
    if (restoring) restoreToken(map, tile, layer, token);
    else placeToken('CROUPIER', map, tile, token, layer);
  }

  for (const { id, key, at } of field.tokens) {
    const tile = requiredBattleCell(state, at);
    put(
      { tile, layer: tokenIdOn(map, tile) ? 'COVERED' : 'TOP' },
      HexObjectFactory.create(id, key),
    );
  }
  for (const { pos, layer: savedLayer, ...participant } of [...creatures].sort(
    (a, b) => Number(a.hp === 0) - Number(b.hp === 0),
  )) {
    const tile = requiredBattleCell(state, pos);
    const layer = savedLayer ?? (participant.hp !== 0 ? 'ACTOR' : 'TOP');
    if (layer === 'TOP' && tokenIdOn(map, tile)) {
      if (restoring) {
        const covered = tokenOn(map, tile)!;
        restoreToken(map, tile, 'TOP', null);
        restoreToken(map, tile, 'COVERED', covered);
      } else moveToken('CROUPIER', map, { tile, layer: 'TOP' }, { tile, layer: 'COVERED' });
    }
    put(
      { tile, layer },
      HexObjectFactory.create(participant.id, battleTokenKeyOfKind(participant.kind)),
    );
    initializeParticipant(state, participant, tile, restoring === true);
  }
}
export function liftBattleTokens(
  world: ServerWorld,
  battle: BattleState,
  heroId: string,
  destination = world,
  at = returnHexOf(destination),
): void {
  const game = GameBoards.ofBoard(world.map);
  const { boardId } = battle;
  const board = game.boardOf(boardId);
  const spot = board && battleTokenCell(board, heroId);
  if (spot && at) {
    GameBoards.ofBoard(destination.map).load(destination);
    removeToken('CROUPIER', board, spot.tile, spot.layer);
    carryHero(destination, at);
  }
  game.unload(boardId);
}
