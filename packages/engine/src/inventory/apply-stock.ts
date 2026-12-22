import { tokenSupplyFailure } from './token-supply-rules';
import type { DomainEvent } from '../commands/types';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import {
  isTokenType,
  mintBaseToken,
  tokenSourceIdOf,
  type TokenSource,
} from '../tokens/game-tokens';
import { DEFAULT_DROP_CONTEXT } from '../tokens/drop-context';
import type { ItemToken } from '../tokens/token-schema';
import { applyAggregate, toAggregate } from './inventory-adapter';
import type { ConsumeItemCommand, GrantItemCommand } from './inventory-commands';
import type { InventoryState } from './inventory-state';
import { countItem, planConsume, planGrant } from './plan-stock';
import type { TEquipSlot } from '../abstraction/hexobject-abstraction';

export type GrantSource = GrantItemCommand['payload']['source'];

export interface IInventoryDraft {
  current: InventoryState | undefined;
  events: DomainEvent[];
}

export interface TokenSupply {
  tokens?: readonly (ItemToken | undefined)[];
  tokenSource?: TokenSource;
}

export interface StockResult {
  inventory: InventoryState | undefined;
  events: DomainEvent[];
  ok: boolean;
}

export function devTokenSource(state: InventoryState): TokenSource {
  return {
    seed: `grant:${state.heroId}`,
    sourceId: tokenSourceIdOf('dev', state.heroId, String(state.idSeq)),
    dropContext: DEFAULT_DROP_CONTEXT,
  };
}

function tokenOfPiece(
  key: THexobjectKey,
  supply: TokenSupply | undefined,
): ((piece: number) => ItemToken) | undefined {
  if (!isTokenType(key)) return undefined;
  return (piece) => supply?.tokens?.[piece] ?? mintBaseToken(supply!.tokenSource!, key, piece);
}

function grant(
  state: InventoryState | undefined,
  key: THexobjectKey,
  amount: number,
  source: GrantSource,
  supply?: TokenSupply,
): StockResult {
  const heroId = state?.heroId ?? '';
  const refuse = (reason: string): StockResult => ({
    inventory: state,
    ok: false,
    events: [{ type: 'ITEM_GRANT_REJECTED', payload: { heroId, key, reason } }],
  });
  if (!state) return refuse('NO_INVENTORY');
  const supplyFailure = tokenSupplyFailure(state, key, amount, supply);
  if (supplyFailure) return refuse(supplyFailure);
  const seq = { next: state.idSeq };
  const plan = planGrant(
    toAggregate(state),
    key,
    amount,
    state.capacityKg,
    () => `${state.heroId}:${seq.next++}`,
    tokenOfPiece(key, supply),
  );
  if (!plan.ok) return refuse(plan.reason);
  const revision = state.revision + 1;
  const next = { ...applyAggregate(state, plan.next), idSeq: seq.next, revision };
  return {
    inventory: next,
    ok: true,
    events: [
      { type: 'ITEM_GRANTED', payload: { heroId, key, amount, source, placedAt: plan.placedAt } },
      { type: 'INVENTORY_CHANGED', payload: { heroId, revision } },
    ],
  };
}

function consume(
  state: InventoryState | undefined,
  key: THexobjectKey,
  amount: number,
  preferredSlot?: TEquipSlot,
): StockResult {
  const heroId = state?.heroId ?? '';
  const refuse = (reason: string): StockResult => ({
    inventory: state,
    ok: false,
    events: [{ type: 'ITEM_CONSUME_REJECTED', payload: { heroId, key, reason } }],
  });
  if (!state) return refuse('NO_INVENTORY');
  const plan = planConsume(toAggregate(state), key, amount, preferredSlot);
  if (!plan.ok) return refuse(plan.reason);
  const revision = state.revision + 1;
  return {
    inventory: { ...applyAggregate(state, plan.next), revision },
    ok: true,
    events: [
      { type: 'ITEM_CONSUMED', payload: { heroId, key, amount } },
      { type: 'INVENTORY_CHANGED', payload: { heroId, revision } },
    ],
  };
}

export function grantToDraft(
  draft: IInventoryDraft,
  key: THexobjectKey,
  amount: number,
  source: GrantSource,
  supply?: TokenSupply,
): boolean {
  const result = grant(draft.current, key, amount, source, supply);
  draft.current = result.inventory;
  draft.events.push(...result.events);
  return result.ok;
}

export function consumeFromDraft(
  draft: IInventoryDraft,
  key: THexobjectKey,
  amount: number,
  preferredSlot?: TEquipSlot,
): boolean {
  const result = consume(draft.current, key, amount, preferredSlot);
  draft.current = result.inventory;
  draft.events.push(...result.events);
  return result.ok;
}

export function countInDraft(draft: IInventoryDraft, key: THexobjectKey): number {
  return draft.current ? countItem(toAggregate(draft.current), key) : 0;
}

function checked(
  state: InventoryState | undefined,
  { heroId, revision }: { heroId: string; revision: number },
  rejectedType: string,
  key: string,
): StockResult | null {
  const reason = !state || state.heroId !== heroId ? 'NO_INVENTORY' : null;
  const stale = state && state.revision !== revision ? 'INVENTORY_STALE' : null;
  const why = reason ?? stale;
  if (!why) return null;
  return {
    inventory: state,
    ok: false,
    events: [{ type: rejectedType, payload: { heroId, key, reason: why } }],
  };
}

export function applyGrantItem(
  state: InventoryState | undefined,
  command: GrantItemCommand,
  supply?: TokenSupply,
) {
  const { key, amount, source } = command.payload;
  const early = checked(state, command.payload, 'ITEM_GRANT_REJECTED', key);
  return early ?? grant(state, key as THexobjectKey, amount, source, supply);
}

export function applyConsumeItem(state: InventoryState | undefined, command: ConsumeItemCommand) {
  const { key, amount } = command.payload;
  const early = checked(state, command.payload, 'ITEM_CONSUME_REJECTED', key);
  return early ?? consume(state, key as THexobjectKey, amount);
}
