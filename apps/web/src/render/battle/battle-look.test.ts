import { describe, expect, it } from 'vitest';
import { battleAssetPaths } from './battle-look';
import { remainsSprite } from '@/render/creature-sprites';

describe('battleAssetPaths', () => {
  it.each(['skeleton-warrior', 'skeleton-king', 'skeleton-archer'])(
    'preloads the %s remains so they are on screen the moment it falls',
    (kind) => {
      expect(battleAssetPaths('crypt')).toContain(remainsSprite(kind));
    },
  );

  it('never lists an empty path', () => {
    expect(battleAssetPaths('crypt').every((path) => path.length > 0)).toBe(true);
  });
});
