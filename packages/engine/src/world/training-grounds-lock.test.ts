import { describe, expect, it } from 'vitest';
import { contentKey } from '../content/content-keys';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { deserializeWorld, serializeWorld } from './server-world';
import { createServerWorld } from './open-board';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from './game-boards-test-setup';

describe('Training Grounds saved with the old locked mark', () => {
  it('is not locked after a reload', () => {
    const old = createServerWorld('camping', 'camp-map', 'seed', 'hero-1', NO_GEAR, testGame());
    const grounds = old.map.tiles.find(
      (tile) => tile.hexobject?.hexobjectKey === contentKey('training-grounds'),
    )?.hexobject;
    if (grounds?.groupType !== EHexobjectGroup.CONSTRUCTION) throw new Error('no Training Grounds');
    grounds.construction.isLocked = true;
    const loaded = deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(old))), 0, testGame());
    const again = loaded.map.tiles.find(
      (tile) => tile.hexobject?.hexobjectKey === contentKey('training-grounds'),
    )?.hexobject;
    expect(again?.groupType === EHexobjectGroup.CONSTRUCTION && again.construction.isLocked).toBe(
      false,
    );
  });
});
