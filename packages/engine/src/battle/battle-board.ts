import type { BattleCreature, BattleState, BattleTerrain, Boulder } from './battle-state';
import { hexNeighbours, sameHex } from './hex-battle-geom';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';

export interface CollectBlockers {
  graves: readonly { hex: IHexCoordinates }[];
  items: readonly { hex: IHexCoordinates }[];
}

export type BattleBoardView = Pick<BattleState, 'board' | 'creatures' | 'boulders'> & {
  collect?: CollectBlockers;
};

const PASSABLE: ReadonlySet<BattleTerrain> = new Set(['floor', 'rubble', 'ledge', 'oil', 'saw']);

export function terrainAt(state: BattleBoardView, hex: IHexCoordinates): BattleTerrain | null {
  return state.board[coordinateKey(hex)] ?? null;
}

export function heightAt(state: BattleBoardView, hex: IHexCoordinates): number {
  return terrainAt(state, hex) === 'ledge' ? 1 : 0;
}

export function isPassableHex(state: BattleBoardView, hex: IHexCoordinates): boolean {
  const terrain = terrainAt(state, hex);
  return terrain !== null && PASSABLE.has(terrain);
}

export function isAlive(creature: BattleCreature): boolean {
  return creature.hp > 0;
}

export function creatureById(state: BattleBoardView, id: string): BattleCreature | null {
  return state.creatures.find((c) => c.id === id) ?? null;
}

export function livingCreatureAt(
  state: BattleBoardView,
  hex: IHexCoordinates,
): BattleCreature | null {
  return state.creatures.find((c) => isAlive(c) && sameHex(c.pos, hex)) ?? null;
}

export function boulderAt(state: BattleBoardView, hex: IHexCoordinates): Boulder | null {
  return state.boulders.find((b) => sameHex(b.pos, hex)) ?? null;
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
): boolean {
  if (!isPassableHex(state, hex)) return false;
  const boulder = boulderAt(state, hex);
  if (boulder && boulder.id !== ignoreId) return false;
  if (state.collect && collectBlocks(state.collect, hex)) return false;
  const occupant = livingCreatureAt(state, hex);
  return !occupant || occupant.id === ignoreId;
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
  return freeNeighbours(state, hex, ignoreId).filter((n) => terrainAt(state, n) !== 'saw');
}

export function livingOnSide(
  state: BattleBoardView,
  side: BattleCreature['side'],
): BattleCreature[] {
  return state.creatures.filter((c) => c.side === side && isAlive(c));
}
