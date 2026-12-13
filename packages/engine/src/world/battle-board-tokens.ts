import type { THexobject } from '../abstraction/hexobject-abstraction';
import type { BoardField } from '../boards/board-field';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { GameBoards } from './game-boards';
import { heroSpotOf, placeHero, transferHero } from './hero-token';
import { openBattleMap } from '../battle/battlefield';
import {
  changeTokenState,
  moveToken,
  placeToken,
  removeToken,
  restoreToken,
  tokenOn,
  type TokenCell,
} from './token-commands';
import { returnHexOf } from './hero-presence';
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
    if (restoring) restoreToken(tile, layer, token);
    else placeToken('CROUPIER', map, tile, token, layer);
  }

  for (const { id, key, at } of field.tokens) {
    const tile = requiredBattleCell(state, at);
    put({ tile, layer: tile.tokenId ? 'COVERED' : 'TOP' }, HexObjectFactory.create(id, key));
  }
  for (const { pos, layer: savedLayer, ...participant } of [...creatures].sort(
    (a, b) => Number(a.hp === 0) - Number(b.hp === 0),
  )) {
    const tile = requiredBattleCell(state, pos);
    const hero = participant.side === 'heroes';
    const layer = savedLayer ?? (participant.hp !== 0 ? 'ACTOR' : 'TOP');
    const held = hero ? heroSpotOf(game, participant.id) : null;
    if (held && !restoring) transferHero('CROUPIER', game, participant.id, state.boardId, pos);
    else if (held) {
      const token = tokenOn(held.map, held.tile, held.layer)!;
      restoreToken(held.tile, held.layer, null);
      restoreToken(tile, layer, token);
    } else {
      if (layer === 'TOP' && tile.tokenId) {
        if (restoring) {
          const covered = map.tokens.get(tile.tokenId, 'TOP')!;
          restoreToken(tile, 'COVERED', covered);
          restoreToken(tile, 'TOP', null);
        } else moveToken('CROUPIER', map, { tile, layer: 'TOP' }, { tile, layer: 'COVERED' });
      }
      put(
        { tile, layer },
        HexObjectFactory.create(
          participant.id,
          hero ? HEXOBJECT_KEYS.HERO : HEXOBJECT_KEYS.SKELETOR,
        ),
      );
    }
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
    const targetGame = GameBoards.ofBoard(destination.map);
    targetGame.load(destination);
    const token = removeToken('CROUPIER', board, spot.tile, spot.layer)!;
    placeHero('CROUPIER', targetGame, destination.mapId, at, token);
    const { battleParticipant: _, battleShields: _shields, ...state } = token;
    const tile = heroSpotOf(targetGame, heroId)!.tile;
    changeTokenState('CROUPIER', destination.map, tile, state, 'ACTOR', true);
  }
  game.unload(boardId);
}
