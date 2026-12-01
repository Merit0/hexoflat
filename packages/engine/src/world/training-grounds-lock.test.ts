import { describe, expect, it } from 'vitest';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { HEXOBJECT_KEYS } from '../registry/hexobjects-registry';
import { createServerWorld, deserializeWorld, serializeWorld } from './server-world';
import { NO_GEAR } from '../map/hero-fog-test-setup';

describe('Training Grounds saved with the old locked mark', () => {
  it('is not locked after a reload', () => {
    const old = createServerWorld('camping', 'camp-map', 'seed', 'hero-1', NO_GEAR);
    const grounds = old.map.tiles.find(
      (tile) => tile.hexobject?.hexobjectKey === HEXOBJECT_KEYS.TRAINING_GROUNDS,
    )?.hexobject;
    if (grounds?.groupType !== EHexobjectGroup.CONSTRUCTION) throw new Error('no Training Grounds');
    grounds.construction.isLocked = true;
    const loaded = deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(old))), 0);
    const again = loaded.map.tiles.find(
      (tile) => tile.hexobject?.hexobjectKey === HEXOBJECT_KEYS.TRAINING_GROUNDS,
    )?.hexobject;
    expect(again?.groupType === EHexobjectGroup.CONSTRUCTION && again.construction.isLocked).toBe(
      false,
    );
  });
});
