import { heroCellOf } from './hero-presence';
import { reloadedWorld } from './saved-board-test-setup';
import { describe, expect, it } from 'vitest';
import { CONTENT_VERSION } from '../content/content-version';
import { projectWorldForClient } from './client-projection';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { testGame } from './game-boards-test-setup';

describe('characterization: a world of the current content version loads', () => {
  it('round-trips a camp world through JSON', () => {
    const world = createServerWorld('camping', 'map-1', 'seed-1', 'hero', NO_GEAR, testGame());
    expect(projectWorldForClient(world, 'PLAYER').contentVersion).toBe(CONTENT_VERSION);
    const loaded = reloadedWorld(world);
    expect(loaded.map.id).toBe('map-1');
    expect(heroCellOf(loaded)).toEqual(heroCellOf(world));
  });
});
