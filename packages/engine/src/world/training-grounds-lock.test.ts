import { reloadedWorld } from './saved-board-test-setup';
import { describe, expect, it } from 'vitest';
import { contentKey } from '../content/content-keys';
import { EHexobjectGroup } from '../abstraction/hexobject-abstraction';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { testGame } from './game-boards-test-setup';
import { tokenOn } from './token-commands';

describe('Training Grounds saved with the old locked mark', () => {
  it.skip('is not locked after a reload @needs-tokens:drawn', () => {
    const old = createServerWorld('camping', 'camp-map', 'seed', 'hero-1', NO_GEAR, testGame());
    const grounds = old.map.cells
      .map((tile) => tokenOn(old.map, tile))
      .find((token) => token?.hexobjectKey === contentKey('training-grounds'));
    if (grounds?.groupType !== EHexobjectGroup.CONSTRUCTION) throw new Error('no Training Grounds');
    grounds.construction.isLocked = true;
    const loaded = reloadedWorld(old);
    const again = loaded.map.cells
      .map((tile) => tokenOn(loaded.map, tile))
      .find((token) => token?.hexobjectKey === contentKey('training-grounds'));
    expect(again?.groupType === EHexobjectGroup.CONSTRUCTION && again.construction.isLocked).toBe(
      false,
    );
  });
});
