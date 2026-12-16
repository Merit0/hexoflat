import { describe, expect, it } from 'vitest';
import { contentKey } from '../content/content-keys';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { deserializeWorld, serializeWorld } from './server-world';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from './game-boards-test-setup';
import { tokenOn } from './token-commands';

describe('Training Grounds saved with the old locked mark', () => {
  it.skip('is not locked after a reload', () => {
    const old = createServerWorld('camping', 'camp-map', 'seed', 'hero-1', NO_GEAR, testGame());
    const grounds = old.map.tiles
      .map((tile) => tokenOn(old.map, tile))
      .find((token) => token?.hexobjectKey === contentKey('training-grounds'));
    if (grounds?.groupType !== EHexobjectGroup.CONSTRUCTION) throw new Error('no Training Grounds');
    grounds.construction.isLocked = true;
    const loaded = deserializeWorld(JSON.parse(JSON.stringify(serializeWorld(old))), 0, testGame());
    const again = loaded.map.tiles
      .map((tile) => tokenOn(loaded.map, tile))
      .find((token) => token?.hexobjectKey === contentKey('training-grounds'));
    expect(again?.groupType === EHexobjectGroup.CONSTRUCTION && again.construction.isLocked).toBe(
      false,
    );
  });
});
