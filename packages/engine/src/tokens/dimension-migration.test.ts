import { readAggregate } from '../aggregates/registry';
import { emptyProgressState } from '../aggregates/progress-state';
import { describe, expect, it } from 'vitest';
import { createTokenFactory } from './factory/create-token-factory';
import { itemTokenSchema } from './token-schema';
import { inventoryStateSchema, emptyInventoryState, mintItem } from '../inventory/inventory-state';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';

function legacyUnique() {
  const result = createTokenFactory().createUnique('last-verdict', {
    seed: 'dimension-migration',
    sourceId: 'test:legacy',
    n: 0,
    mapTier: 4,
  });
  if (!result.ok) throw new Error(result.refusal.code);
  return result.value;
}

describe('legacy unique persistence characterization', () => {
  it('preserves the complete authored item through the inventory reader', () => {
    const token = legacyUnique();
    const state = emptyInventoryState('hero');
    state.bag[0] = {
      id: 'hero:0',
      key: 'sword',
      type: EHexobjectGroup.EQUIPMENT,
      amount: 1,
      token,
    };
    const loaded = inventoryStateSchema.parse(JSON.parse(JSON.stringify(state)));
    expect(loaded.bag[0]!.token).toEqual(token);
    expect(itemTokenSchema.parse(token)).toEqual(token);
    expect(token).toMatchObject({ uniqueKey: 'last-verdict', price: 2400, skills: ['b_strike'] });
  });
});

function oldAlien() {
  const token: Record<string, unknown> = { ...legacyUnique() };
  const tier = token.tier;
  delete token.tier;
  delete token.tokenType;
  delete token.dimension;
  return {
    ...token,
    origin: tier,
    rarity: 'god-executor',
    generatorVersion: 4,
    description: [
      {
        key: 'content.tokens.line.kind',
        params: {
          type: 'content.tokens.noun.sword',
          realm: 'content.tokens.realm.god-executor',
        },
      },
    ],
  };
}

it('REQ-SAVE-23 refuses old token identity inside inventory v6 and progress v19', () => {
  const token = oldAlien();
  expect(itemTokenSchema.safeParse(token).success).toBe(false);
  const inventory = emptyInventoryState('hero');
  const cell = { ...mintItem(inventory, 'sword', 1), token };
  const raw = { ...inventory, bag: [cell, ...inventory.bag.slice(1)] };
  expect(() => readAggregate('inventory', 6, raw)).toThrow(
    expect.objectContaining({ code: 'SAVE_DOCUMENT_INVALID' }),
  );
  const progress = emptyProgressState('hero');
  const listing = { key: 'sword', amount: 1, unitPrice: 100, token };
  const stored = { ...progress, listings: [listing, ...progress.listings.slice(1)] };
  expect(() => readAggregate('progress', 19, stored)).toThrow(
    expect.objectContaining({ code: 'SAVE_DOCUMENT_INVALID' }),
  );
});
