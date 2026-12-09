import type { BoardToken } from '../boards/board-field';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { BattleCreature, BattleState } from './battle-state';

export type ParticipantStore = Pick<BattleState, 'creatures' | 'field'>;
export type ShieldStore = Pick<BattleState, 'placedShields'>;
export type ParticipantTraits = Omit<BattleCreature, 'pos' | 'hp' | 'maxHp'>;

export function newParticipant(
  traits: ParticipantTraits,
  at: IHexCoordinates,
  hp: number,
  maxHp: number,
): BattleCreature {
  const { id, side, kind, weight, force, hands, bag, ...rest } = traits;
  return { id, side, kind, pos: { ...at }, hp, maxHp, weight, force, hands, bag, ...rest };
}

export function placedAt(participant: BattleCreature, at: IHexCoordinates): BattleCreature {
  return { ...participant, pos: at };
}

export function participantsOf(store: Pick<ParticipantStore, 'creatures'>): BattleCreature[] {
  return store.creatures;
}

export function participantById(
  store: Pick<ParticipantStore, 'creatures'>,
  id: string,
): BattleCreature | null {
  return store.creatures.find((participant) => participant.id === id) ?? null;
}

export function positionOf(
  store: Pick<ParticipantStore, 'creatures'>,
  participant: Pick<BattleCreature, 'id'>,
): IHexCoordinates {
  const stored = participantById(store, participant.id);
  if (!stored) throw new Error(`PARTICIPANT_MISSING: ${participant.id}`);
  return stored.pos;
}

export function participantsOnSide(
  store: Pick<ParticipantStore, 'creatures'>,
  side: BattleCreature['side'],
): BattleCreature[] {
  return store.creatures.filter((participant) => participant.side === side);
}

export function shieldsOf(store: ShieldStore): IHexCoordinates[] {
  return store.placedShields;
}

export function setShields(store: ShieldStore, shields: IHexCoordinates[]): void {
  store.placedShields = shields;
}

export function hpOf(participant: Pick<BattleCreature, 'hp'>): number {
  return participant.hp;
}

export function maxHpOf(participant: Pick<BattleCreature, 'maxHp'>): number {
  return participant.maxHp;
}

export function moveParticipant(
  state: ParticipantStore,
  participant: BattleCreature,
  to: IHexCoordinates,
): IHexCoordinates {
  const from = participant.pos;
  participant.pos = { ...to };
  return from;
}

export function heal(participant: BattleCreature, amount: number): number {
  const before = participant.hp;
  participant.hp = Math.min(participant.maxHp, participant.hp + amount);
  return participant.hp - before;
}

export function fieldTokenById(
  store: Pick<ParticipantStore, 'field'>,
  id: string,
): BoardToken | null {
  return store.field.tokens.find((token) => token.id === id) ?? null;
}

export function fieldTokenPosition(token: BoardToken): IHexCoordinates {
  return token.at;
}

export function moveFieldToken(
  state: ParticipantStore,
  token: BoardToken,
  to: IHexCoordinates,
): void {
  token.at = { ...to };
}

export function handsOf(participant: Pick<BattleCreature, 'hands'>): BattleCreature['hands'] {
  return participant.hands;
}

export function bagOf(participant: Pick<BattleCreature, 'bag'>): BattleCreature['bag'] {
  return participant.bag;
}

export function fieldOf(store: Pick<ParticipantStore, 'field'>): BattleState['field'] {
  return store.field;
}

export function setHp(participant: BattleCreature, hp: number): void {
  participant.hp = hp;
}

export function setHands(participant: BattleCreature, hands: BattleCreature['hands']): void {
  participant.hands = hands;
}

export function setBag(participant: BattleCreature, bag: BattleCreature['bag']): void {
  participant.bag = bag;
}

export function setField(
  store: Pick<ParticipantStore, 'field'>,
  field: BattleState['field'],
): void {
  store.field = field;
}
