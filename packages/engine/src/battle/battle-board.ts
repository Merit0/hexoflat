import type { BattleCreature, BattleCreatureView, BattleState } from './battle-state';
import { hexNeighbours, sameHex } from './hex-battle-geom';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import { actorMayStandOn, type StandingActor } from '../boards/actor-stand';
import { tokensAt, type BoardToken } from '../boards/board-field';
import { isTerrainPassable, type TerrainId } from '../boards/terrain';
import { getPrototype } from '../content/content-accessors';
import { tokenOn } from '../world/token-commands';
import { capableTokenAt, tokenCan, type BattleCapability } from './battle-field';
import {
  battleCellAt,
  battlePropAt,
  boardOfBattle,
  hpOf,
  participantById,
  participantsOf,
  positionOf,
} from './participants';

export interface CollectBlockers {
  graves: readonly { hex: IHexCoordinates }[];
  items: readonly { hex: IHexCoordinates }[];
}

export type ProjectedBoard = Pick<
  import('./battle-state').BattleSnapshot,
  'field' | 'creatures'
> & {
  collect?: CollectBlockers;
};

export type BattleBoardView = BattleState | ProjectedBoard;

export function terrainAt(state: BattleBoardView, hex: IHexCoordinates): TerrainId | null {
  return (
    ('boardId' in state
      ? battleCellAt(state, hex)?.terrain
      : state.field.cells[coordinateKey(hex)]) ?? null
  );
}

export function isHazardHex(state: BattleBoardView, hex: IHexCoordinates): boolean {
  return propAt(state, hex, 'hazard') !== null;
}

export function heightAt(state: BattleBoardView, hex: IHexCoordinates): number {
  return terrainAt(state, hex) === 'ledge' ? 1 : 0;
}

export function isPassableHex(state: BattleBoardView, hex: IHexCoordinates): boolean {
  const terrain = terrainAt(state, hex);
  if (terrain === null || !isTerrainPassable(terrain)) return false;
  return propAt(state, hex, 'blocks') === null;
}

export function isAlive(creature: BattleCreature): boolean {
  return hpOf(creature) > 0;
}

export function creatureById(state: ProjectedBoard, id: string): BattleCreatureView | null;
export function creatureById(state: BattleBoardView, id: string): BattleCreature | null;
export function creatureById(state: BattleBoardView, id: string): BattleCreature | null {
  return participantById(state, id);
}

export function livingCreatureAt(
  state: ProjectedBoard,
  hex: IHexCoordinates,
): BattleCreatureView | null;
export function livingCreatureAt(
  state: BattleBoardView,
  hex: IHexCoordinates,
): BattleCreature | null;
export function livingCreatureAt(
  state: BattleBoardView,
  hex: IHexCoordinates,
): BattleCreature | null {
  return (
    participantsOf(state).find((c) => isAlive(c) && sameHex(positionOf(state, c), hex)) ?? null
  );
}

export function pushableAt(state: BattleBoardView, hex: IHexCoordinates): BoardToken | null {
  return propAt(state, hex, 'pushable');
}

function propAt(
  state: BattleBoardView,
  hex: IHexCoordinates,
  capability: BattleCapability,
): BoardToken | null {
  if (!('boardId' in state)) return capableTokenAt(state.field, hex, capability);
  const tile = battleCellAt(state, hex);
  if (!tile) return null;
  const map = boardOfBattle(state);
  for (const layer of ['TOP', 'COVERED'] as const) {
    const prop = battlePropAt(map, { tile, layer });
    if (prop && tokenCan(prop, capability)) return prop;
  }
  return null;
}

function collectBlocks(collect: CollectBlockers, hex: IHexCoordinates): boolean {
  return (
    collect.graves.some((grave) => sameHex(grave.hex, hex)) ||
    collect.items.some((item) => sameHex(item.hex, hex))
  );
}

export function isFreeHex(
  state: BattleBoardView,
  hex: IHexCoordinates,
  ignoreId?: string,
  standingActor: StandingActor = 'PLAYER',
): boolean {
  if (!isPassableHex(state, hex)) return false;
  const pushable = pushableAt(state, hex);
  if (pushable && pushable.id !== ignoreId) return false;
  if (state.collect && collectBlocks(state.collect, hex)) return false;
  if ('boardId' in state) {
    const tile = battleCellAt(state, hex)!;
    const map = boardOfBattle(state);
    for (const layer of ['TOP', 'COVERED'] as const) {
      const token = tokenOn(map, tile, layer);
      if (token && token.id !== ignoreId && !actorMayStandOn(token, standingActor)) return false;
    }
    const actor = tokenOn(map, tile, 'ACTOR');
    return (
      !actor?.battleParticipant || hpOf(actor.battleParticipant) === 0 || actor.id === ignoreId
    );
  }
  return (
    tokensAt(state.field, hex).every(
      ({ id, key }) =>
        id === ignoreId || actorMayStandOn({ ...getPrototype(key), id }, standingActor),
    ) &&
    !participantsOf(state).some(
      (creature) => creature.id !== ignoreId && sameHex(positionOf(state, creature), hex),
    )
  );
}

export function freeNeighbours(
  state: BattleBoardView,
  hex: IHexCoordinates,
  ignoreId?: string,
): IHexCoordinates[] {
  return hexNeighbours(hex).filter((n) => isFreeHex(state, n, ignoreId));
}

export function strikeSideHexes(
  state: BattleBoardView,
  hex: IHexCoordinates,
  ignoreId?: string,
): IHexCoordinates[] {
  return freeNeighbours(state, hex, ignoreId).filter((n) => !isHazardHex(state, n));
}

export function livingOnSide(
  state: ProjectedBoard,
  side: BattleCreature['side'],
): BattleCreatureView[];
export function livingOnSide(
  state: BattleBoardView,
  side: BattleCreature['side'],
): BattleCreature[];
export function livingOnSide(
  state: BattleBoardView,
  side: BattleCreature['side'],
): BattleCreature[] {
  return participantsOf(state).filter((c) => c.side === side && isAlive(c));
}
