import { describe, expect, it } from 'vitest';
import { CONTENT_VERSION } from '../content/content-version';
import { deserializeWorld, serializeWorld, StaleWorldError, staleWorldOf } from './server-world';
import { createServerWorld } from './hero-presence-test-setup';
import { NO_GEAR } from '../map/hero-fog-test-setup';
import { testGame } from './game-boards-test-setup';

const OBSOLETE_VERSION = 1;

function storedWorld(contentVersion: number): unknown {
  const raw = JSON.parse(
    JSON.stringify(
      serializeWorld(
        createServerWorld('silesia', 'map-s', 'seed-s', 'hero-1', NO_GEAR, testGame()),
      ),
    ),
  ) as { contentVersion: number };
  raw.contentVersion = contentVersion;
  return raw;
}

describe('a world saved with another content version (LG5a, D5)', () => {
  it('is reported as stale with its location and map id', () => {
    const stale = staleWorldOf(storedWorld(OBSOLETE_VERSION));
    expect(stale).toBeInstanceOf(StaleWorldError);
    expect(stale).toMatchObject({
      locationKey: 'silesia',
      mapId: 'map-s',
      found: OBSOLETE_VERSION,
    });
  });

  it('is not stale with the current content version', () => {
    expect(staleWorldOf(storedWorld(CONTENT_VERSION))).toBeNull();
  });

  it('keeps version 1 and unknown versions obsolete (DA5a2-4)', () => {
    for (const version of [0, 1, 4, 999, '2', null, undefined])
      expect(
        staleWorldOf({ ...(storedWorld(3) as object), contentVersion: version }),
      ).toMatchObject({ found: version });
  });

  it('REQ-SAVE-24 rejects a version 2 client projection', () => {
    const old = storedWorld(2);
    expect(staleWorldOf(old)).toMatchObject({ found: 2 });
    expect(() => deserializeWorld(old, 0, testGame())).toThrow(StaleWorldError);
  });

  it('throws a StaleWorldError on load instead of a parse error', () => {
    expect(() => deserializeWorld(storedWorld(OBSOLETE_VERSION), 0, testGame())).toThrow(
      StaleWorldError,
    );
  });
});
