import { expect, it } from 'vitest';
import { HexObjectFactory } from '../factory/hex-object-factory';
import { emptyInventoryState } from '../inventory/inventory-state';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { descentKeyRefusal, grantDelveKey } from './delve-keys';
import { HERO } from './delve-test-setup';

const MAP = 'delve-map';
const descent = (isLocked: boolean) =>
  HexObjectFactory.create('play:t1', HEXOBJECT_KEYS.DELVE_DESCENT, { isLocked });

function bagWithKeyOf(mapId: string) {
  const draft = { current: emptyInventoryState(HERO), events: [] };
  grantDelveKey(draft, mapId);
  return draft.current;
}

it('a locked descent without a key is refused', () => {
  expect(descentKeyRefusal(descent(true), emptyInventoryState(HERO), MAP)).toBe(
    'DELVE_KEY_REQUIRED',
  );
});

it('the key of another level does not open a locked descent', () => {
  expect(descentKeyRefusal(descent(true), bagWithKeyOf('other-map'), MAP)).toBe(
    'DELVE_KEY_REQUIRED',
  );
});

it('the key of the level opens a locked descent', () => {
  expect(descentKeyRefusal(descent(true), bagWithKeyOf(MAP), MAP)).toBeNull();
});

it('an open descent needs no key', () => {
  expect(descentKeyRefusal(descent(false), emptyInventoryState(HERO), MAP)).toBeNull();
});
