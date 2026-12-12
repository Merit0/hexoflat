import type { DomainEvent } from '../commands/types';
import type { BoardField, BoardToken } from '../boards/board-field';
import type { ContainerState } from '../containers/container';
import { CONTENT } from '../content/content-map';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { HexTileModel } from '../map/models/hex-tile-model';
import {
  changeTokenState,
  moveToken,
  removeToken,
  restoreTokenState,
  tokenOn,
} from '../world/token-commands';
import type {
  BattleCreature,
  BattleCreatureView,
  BattleHand,
  BattleItem,
  BattleSetup,
  BattleState,
  Grave,
} from './battle-state';

import {
  battleBoardStore,
  battleFieldOf,
  battlePropAt,
  battleTokenCell,
  boardOfBattle,
  requiredBattleCell,
} from './battle-field';

export {
  battleBoardStore,
  battleCellAt,
  battlePropAt,
  battleTokenCell,
  bindBattleBoard,
  clearBattleCell,
  boardOfBattle,
  requiredBattleCell,
  setField,
} from './battle-field';

export type ParticipantStore = BattleState;
export type ParticipantView = { creatures: readonly BattleCreatureView[] };
type ParticipantSource = BattleState | ParticipantView;
type ParticipantState = BattleCreature;
const nativeParticipants = new WeakMap<BattleCreature, BattleState>();
const battleParticipants = new WeakMap<BattleState, Map<string, BattleCreature>>();

type ShieldStore = BattleState | { placedShields: IHexCoordinates[] };
export type ParticipantTraits = Omit<BattleCreature, 'hp' | 'maxHp'>;

export function newParticipant(
  traits: ParticipantTraits,
  at: IHexCoordinates,
  hp: number,
  maxHp: number,
): BattleCreatureView {
  const { id, side, kind, weight, force, hands, bag, ...rest } = traits;
  return { id, side, kind, pos: { ...at }, hp, maxHp, weight, force, hands, bag, ...rest };
}

export function placedAt(participant: BattleCreature, at: IHexCoordinates): BattleCreatureView {
  return { ...participant, pos: at };
}

function storedParticipant(state: BattleState, id: string) {
  const token = boardOfBattle(state).tokens.byId(id);
  if (!token?.battleParticipant) throw new Error(`PARTICIPANT_MISSING: ${id}`);
  return token.battleParticipant;
}

export function participantById(store: ParticipantView, id: string): BattleCreatureView | null;
export function participantById(store: ParticipantSource, id: string): BattleCreature | null;
export function participantById(store: ParticipantSource, id: string): BattleCreature | null {
  if (!('boardId' in store)) return store.creatures.find((p) => p.id === id) ?? null;
  let views = battleParticipants.get(store);
  if (!views) {
    views = new Map<string, BattleCreature>();
    battleParticipants.set(store, views);
  }
  if (!boardOfBattle(store).tokens.byId(id)?.battleParticipant) return null;
  const existing = views.get(id);
  if (existing) return existing;
  const read = () => storedParticipant(store, id);
  const { side, weight, force } = read();
  const view: BattleCreature = {
    id,
    side,
    get kind() {
      return read().kind;
    },
    get hp() {
      return read().hp;
    },
    get maxHp() {
      return read().maxHp;
    },
    weight,
    force,
    get hands() {
      return read().hands;
    },
    get bag() {
      return read().bag;
    },
    get equipment() {
      return read().equipment;
    },
    get trophyBonus() {
      return read().trophyBonus;
    },
  };
  views.set(id, view);
  nativeParticipants.set(view, store);
  return view;
}

export function participantsOf(store: ParticipantView): BattleCreatureView[];
export function participantsOf(store: ParticipantSource): BattleCreature[];
export function participantsOf(store: ParticipantSource): BattleCreature[] {
  return 'boardId' in store
    ? battleBoardStore(store).participantIds.map((id) => participantById(store, id)!)
    : [...store.creatures];
}

export function positionOf(
  store: ParticipantSource,
  { id }: Pick<BattleCreature, 'id'>,
): IHexCoordinates {
  const at =
    'boardId' in store
      ? battleTokenCell(boardOfBattle(store), id)?.tile.coordinates
      : store.creatures.find((p) => p.id === id)?.pos;
  if (!at) throw new Error(`PARTICIPANT_MISSING: ${id}`);
  return { ...at };
}

export function participantsOnSide(
  store: ParticipantSource,
  side: BattleCreature['side'],
): BattleCreature[] {
  return participantsOf(store).filter((participant) => participant.side === side);
}

export function shieldsOf(store: ShieldStore): IHexCoordinates[] {
  return 'boardId' in store ? participantShields(store, store.activeId) : store.placedShields;
}

export function participantShields(state: BattleState, id: string): IHexCoordinates[] {
  return (
    boardOfBattle(state)
      .tokens.byId(id)
      ?.battleShields?.map((at) => ({ ...at })) ?? []
  );
}

export function setShields(state: BattleState, shields: IHexCoordinates[]): void {
  setParticipantShields(state, state.activeId, shields);
}

export function setParticipantShields(
  state: BattleState,
  id: string,
  shields: IHexCoordinates[],
  restoring = false,
): void {
  const map = boardOfBattle(state);
  const cell = battleTokenCell(map, id);
  if (!cell) return;
  const token = tokenOn(map, cell.tile, cell.layer)!;
  const { battleShields: previous, ...next } = token;
  if (!previous?.length && !shields.length) return;
  const updated = shields.length
    ? { ...next, battleShields: shields.map((at) => ({ ...at })) }
    : next;
  if (restoring) restoreTokenState(token, updated);
  else changeTokenState('CROUPIER', map, cell.tile, updated, cell.layer, true);
}

export function hpOf(participant: Pick<BattleCreature, 'hp'>): number {
  return participant.hp;
}

export function maxHpOf(participant: Pick<BattleCreature, 'maxHp'>): number {
  return participant.maxHp;
}

export function moveParticipant(
  state: BattleState,
  participant: BattleCreature,
  to: IHexCoordinates,
): IHexCoordinates {
  const map = boardOfBattle(state);
  const from = battleTokenCell(map, participant.id)!;
  const tile = requiredBattleCell(state, to);
  if (tile !== from.tile) {
    const occupant = tokenOn(map, tile, 'ACTOR')?.battleParticipant;
    if (occupant?.side === 'heroes' && hpOf(occupant) === 0) {
      moveToken(
        'CROUPIER',
        map,
        { tile, layer: 'ACTOR' },
        { tile, layer: tile.coveredTokenId ? 'TOP' : 'COVERED' },
      );
    }
    moveToken(participant.side === 'heroes' ? 'PLAYER' : 'AI', map, from, { tile, layer: 'ACTOR' });
  }
  return { ...from.tile.coordinates };
}

export function heal(participant: BattleCreature, amount: number): number {
  const before = participant.hp;
  const hp = Math.min(participant.maxHp, before + amount);
  setHp(participant, hp);
  return hp - before;
}

export function fieldTokenById(
  state: BattleState | { field: BoardField },
  id: string,
): BoardToken | null {
  if (!('boardId' in state)) return state.field.tokens.find((token) => token.id === id) ?? null;
  const board = boardOfBattle(state);
  const cell = battleTokenCell(board, id);
  return cell ? battlePropAt(board, cell) : null;
}

export function fieldTokenPosition(token: BoardToken): IHexCoordinates {
  return token.at;
}

export function moveFieldToken(state: BattleState, token: BoardToken, to: IHexCoordinates): void {
  const board = boardOfBattle(state);
  const from = battleTokenCell(board, token.id)!;
  const tile = requiredBattleCell(state, to);
  const layer = tile.tokenId === null ? 'TOP' : 'COVERED';
  moveToken('CROUPIER', board, from, { tile, layer });
}

export function handsOf(participant: Pick<BattleCreature, 'hands'>): BattleCreature['hands'] {
  return participant.hands;
}

export function bagOf(participant: Pick<BattleCreature, 'bag'>): BattleCreature['bag'] {
  return participant.bag;
}

export function fieldOf(state: BattleState): BoardField {
  return battleFieldOf(state);
}

export function participantSnapshot(
  state: BattleState,
  participant: BattleCreature,
): BattleCreatureView {
  const { id, side, kind, ...stats } = structuredClone(participantData(state, participant));
  return { id, side, kind, pos: positionOf(state, participant), ...stats };
}

function participantData(state: BattleState, { id }: BattleCreature): ParticipantState {
  const { killed: _, ...stats } = storedParticipant(state, id);
  return stats;
}

function writeParticipant(
  state: BattleState,
  participant: ParticipantState,
  tile: HexTileModel,
  restoring = false,
): void {
  const map = boardOfBattle(state);
  const spot = battleTokenCell(map, participant.id)!;
  const token = tokenOn(map, tile, spot.layer)!;
  const killed = participant.side === 'enemies' && participant.hp === 0;
  const revive = token.battleParticipant?.killed && !killed;
  const sprite = CONTENT[token.hexobjectKey]?.remainsSpritePath;
  const next = {
    ...(revive ? HexObjectFactory.create(token.id, token.hexobjectKey) : token),
    battleParticipant: { ...participant, ...(killed ? { killed: true as const } : {}) },
    ...(killed && sprite
      ? { spritePath: sprite, isInteractable: token.container?.status !== 'empty' }
      : {}),
  };
  if (restoring) restoreTokenState(token, next);
  else changeTokenState('CROUPIER', map, tile, next, spot.layer, true);
  if (killed && spot.layer === 'ACTOR') {
    if (tile.tokenId)
      moveToken('CROUPIER', map, { tile, layer: 'TOP' }, { tile, layer: 'COVERED' });
    moveToken('CROUPIER', map, spot, { tile, layer: 'TOP' });
  } else if (revive) {
    moveToken('CROUPIER', map, spot, { tile, layer: 'ACTOR' });
    if (tile.coveredTokenId)
      moveToken('CROUPIER', map, { tile, layer: 'COVERED' }, { tile, layer: 'TOP' });
  }
}

export function initializeParticipant(
  state: BattleState,
  participant: ParticipantState,
  tile: HexTileModel,
  restoring: boolean,
): void {
  writeParticipant(state, structuredClone(participant), tile, restoring);
}

function changeParticipant(participant: BattleCreature, patch: Partial<ParticipantState>): void {
  const state = nativeParticipants.get(participant);
  if (!state) throw new Error(`PARTICIPANT_MISSING: ${participant.id}`);
  const spot = battleTokenCell(boardOfBattle(state), participant.id)!;
  writeParticipant(
    state,
    { ...participantData(state, participant), ...structuredClone(patch) },
    spot.tile,
  );
}

export function setHp(participant: BattleCreature, hp: number): void {
  changeParticipant(participant, { hp });
}

export function setTrophyBonus(participant: BattleCreature, trophyBonus: number): void {
  changeParticipant(participant, { trophyBonus });
}

export function applyDamage(
  participant: BattleCreature,
  amount: number,
  trophyBonus = 0,
): DomainEvent | null {
  const before = hpOf(participant);
  if (amount <= 0 || before <= 0) return null;
  const hp = Math.max(0, before - amount);
  setHp(participant, hp);
  if (hp === 0 && participant.side === 'enemies' && trophyBonus > 0)
    setTrophyBonus(participant, trophyBonus);
  return { type: 'CREATURE_DAMAGED', payload: { creatureId: participant.id, amount, hp } };
}

export function setHand(
  participant: BattleCreature,
  hand: BattleHand,
  item: BattleItem | null,
): void {
  setHands(participant, { ...participant.hands, [hand]: item });
}

export function setHands(participant: BattleCreature, hands: BattleCreature['hands']): void {
  changeParticipant(participant, { hands });
}

export function setBag(participant: BattleCreature, bag: BattleCreature['bag']): void {
  changeParticipant(participant, { bag });
}

export function setParticipantContainer(
  state: BattleState,
  id: string,
  container: ContainerState,
  restoring = false,
): void {
  const map = boardOfBattle(state);
  const cell = battleTokenCell(map, id)!;
  const token = tokenOn(map, cell.tile, cell.layer)!;
  const next = {
    ...token,
    container: structuredClone(container),
    isInteractable: container.status !== 'empty',
  };
  if (restoring) restoreTokenState(token, next);
  else changeTokenState('CROUPIER', map, cell.tile, next, cell.layer, true);
}

export function participantContainer(state: BattleState, id: string): ContainerState | undefined {
  return boardOfBattle(state).tokens.byId(id)?.container;
}

export function retainParticipants(state: BattleState, ids: string[]): void {
  const map = boardOfBattle(state);
  const { participantIds } = battleBoardStore(state);
  for (const id of participantIds) {
    if (ids.includes(id)) continue;
    const cell = battleTokenCell(map, id)!;
    removeToken('CROUPIER', map, cell.tile, cell.layer);
  }
  participantIds.splice(0, participantIds.length, ...ids);
}

export function setParticipantHealth(participant: BattleCreature, hp: number, maxHp: number): void {
  changeParticipant(participant, { hp, maxHp });
}

export function setEquipment(
  participant: BattleCreature,
  equipment: BattleCreature['equipment'],
): void {
  changeParticipant(participant, { equipment });
}

export function battleLayoutOf({ field, creatures, ...control }: BattleSetup) {
  return { field, participants: creatures, control };
}

export function attachGraveContainer(state: BattleState, grave: Grave, restoring = false): void {
  if (grave.container) setParticipantContainer(state, grave.id, grave.container, restoring);
  Object.defineProperty(grave, 'container', {
    configurable: true,
    enumerable: true,
    get: () => participantContainer(state, grave.id),
  });
}
