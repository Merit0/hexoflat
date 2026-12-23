import { savedBoardOf } from './saved-board-test-setup';
import { describe, expect, it } from 'vitest';
import { CONTENT_VERSION } from '../content/content-version';
import { StaleWorldError, staleWorldOf } from './server-world';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { testGame } from './game-boards-test-setup';

const OBSOLETE_VERSION = 1;

function storedWorld(contentVersion: number): object {
  const cave = createServerWorld('cave', 'map-s', 'seed-s', 'hero-1', NO_GEAR, testGame());
  return { ...(savedBoardOf(cave).document as object), contentVersion };
}

describe('a world saved with another content version (LG5a, D5)', () => {
  it('is reported as stale with its location and map id', () => {
    const stale = staleWorldOf(storedWorld(OBSOLETE_VERSION));
    expect(stale).toBeInstanceOf(StaleWorldError);
    expect(stale).toMatchObject({
      locationKey: 'cave',
      mapId: 'map-s',
      found: OBSOLETE_VERSION,
    });
  });

  it('is not stale with the current content version', () => {
    expect(staleWorldOf(storedWorld(CONTENT_VERSION))).toBeNull();
  });

  it('keeps version 1 and unknown versions obsolete (DA5a2-4)', () => {
    for (const version of [0, 1, 4, 999, '2', null, undefined])
      expect(staleWorldOf({ ...storedWorld(3), contentVersion: version })).toMatchObject({
        found: version,
      });
  });

  it('REQ-SAVE-24 reports a version 2 world as stale', () => {
    expect(staleWorldOf(storedWorld(2))).toMatchObject({ found: 2 });
  });
});
