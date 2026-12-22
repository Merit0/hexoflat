import { describe, expect, it } from 'vitest';
import { emptyProgressState } from '../aggregates/progress-state';
import { emptyInventoryState } from '../inventory/inventory-state';
import { carriedDelveKey, grantDelveKey } from './delve-keys';
import { HERO, NORTH, WEST, enter, mapOf } from './delve-test-setup';
import { releaseLostDelve } from './release-lost-delve';

const portalFrom = (originMapId: string) => ({
  originLocationKey: 'cave' as const,
  originMapId,
  originHex: { columnIndex: 3, rowIndex: 3 },
  originTokenId: 'play:t1',
  campHex: null,
  campTokenId: null,
});

function twoOpenDelves() {
  const delves = enter(enter(undefined, NORTH).delves, WEST).delves;
  const [lost, kept] = [mapOf(delves, NORTH), mapOf(delves, WEST)];
  const draft = { current: emptyInventoryState(HERO), events: [] };
  for (const mapId of [lost, kept]) expect(grantDelveKey(draft, mapId)).toBe(true);
  return {
    progress: { ...emptyProgressState(HERO), delves },
    inventory: draft.current,
    lost,
    kept,
  };
}

describe('REQ-JR-03 a delve whose saved level is lost', () => {
  it('REQ-JR-03 frees only its own record and removes only its own keys', () => {
    const { progress, inventory, lost, kept } = twoOpenDelves();
    const released = releaseLostDelve(progress, inventory, lost);
    expect(Object.keys(released.progress.delves!.records)).toEqual([WEST]);
    expect(released.removed).toEqual([lost]);
    expect(carriedDelveKey(released.inventory, lost)).toBeUndefined();
    expect(carriedDelveKey(released.inventory, kept)).toBeDefined();
  });

  it('REQ-JR-03 drops a portal to the lost level and keeps any other portal', () => {
    const { progress, inventory, lost, kept } = twoOpenDelves();
    const portalAfter = (originMapId: string) =>
      releaseLostDelve({ ...progress, portal: portalFrom(originMapId) }, inventory, lost).progress
        .portal;
    expect(portalAfter(lost)).toBeNull();
    expect(portalAfter(kept)).toEqual(portalFrom(kept));
  });

  it('REQ-JR-03 removes a level that no delve record holds', () => {
    const { progress, inventory } = twoOpenDelves();
    const released = releaseLostDelve(progress, inventory, 'orphan');
    expect(released.removed).toEqual(['orphan']);
    expect(released.progress.delves).toEqual(progress.delves);
    expect(released.inventory).toBe(inventory);
  });
});
