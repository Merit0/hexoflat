import { describe, expect, it } from 'vitest';
import { sampleToken } from '../tokens/token-test-setup';
import { emptyInventoryState, inventoryStateSchema, mintItem } from './inventory-state';

describe('inventory cell schema (D1)', () => {
  const stateWithSword = () => {
    const state = emptyInventoryState('hero');
    state.equip.weapon = { ...mintItem(state, 'sword', 1), token: sampleToken() };
    return state;
  };
  const tokenCell = () => stateWithSword().equip.weapon!;

  it('refuses an unknown field next to a token (strict branch)', () => {
    const state = stateWithSword();
    (state.equip.weapon as unknown as Record<string, unknown>).extra = 1;
    expect(inventoryStateSchema.safeParse(state).success).toBe(false);
  });

  it('refuses a token whose type differs from the cell key', () => {
    const state = stateWithSword();
    state.equip.weapon = { ...tokenCell(), key: 'axe' };
    expect(inventoryStateSchema.safeParse(state).success).toBe(false);
  });

  it('refuses a token cell with more than one piece', () => {
    const state = stateWithSword();
    state.equip.weapon = { ...tokenCell(), amount: 2 };
    expect(inventoryStateSchema.safeParse(state).success).toBe(false);
  });

  it('refuses a broken token instead of dropping it', () => {
    const state = stateWithSword();
    state.equip.weapon = { ...tokenCell(), token: { ...tokenCell().token!, price: -1 } };
    expect(inventoryStateSchema.safeParse(state).success).toBe(false);
  });

  it('keeps the token through a JSON round trip', () => {
    const state = stateWithSword();
    const again = inventoryStateSchema.parse(JSON.parse(JSON.stringify(state)));
    expect(again.equip.weapon!.token).toEqual(state.equip.weapon!.token);
  });
});
