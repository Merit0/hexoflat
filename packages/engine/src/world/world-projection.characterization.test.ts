import { describe, expect, it } from 'vitest';
import { CONTENT_VERSION } from '../content/content-version';
import { deserializeWorld, serializeWorld } from './server-world';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from './game-boards-test-setup';

describe('characterization: a world of the current content version loads', () => {
  it.skip('round-trips a camp world through JSON', () => {
    const world = createServerWorld('camping', 'map-1', 'seed-1', 'hero', NO_GEAR, testGame());
    const raw: unknown = JSON.parse(JSON.stringify(serializeWorld(world)));
    expect((raw as { contentVersion: number }).contentVersion).toBe(CONTENT_VERSION);
    const loaded = deserializeWorld(raw, 0, testGame());
    expect(loaded.mapId).toBe('map-1');
    expect(loaded.heroCoordinates).toEqual(world.heroCoordinates);
  });
});
