import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { CELL_TYPE_IDS } from '@hexoflat/engine/boards/cell-type';
import { terrainLook } from './terrain-look';

const PUBLIC_DIR = path.resolve(__dirname, '../../public');

describe('terrainLook', () => {
  it('leaves ground to the tile texture and gives every other terrain a look', () => {
    expect(terrainLook('ground')).toBeNull();
    expect(terrainLook(undefined)).toBeNull();
    for (const id of CELL_TYPE_IDS.filter((terrain) => terrain !== 'ground')) {
      expect(terrainLook(id), id).not.toBeNull();
    }
  });

  it('draws mountains with the rock sprite and water with the water hex', () => {
    expect(terrainLook('mountain')?.sprite).toBe('/hex-assets/hex-resources/rock-token-image.png');
    expect(terrainLook('water')?.background).toBe('/hex-assets/board-hexes/water-hex.png');
    expect(terrainLook('water')?.sprite).toBeNull();
  });

  it.each(['snow', 'moss', 'crystal', 'marble'] as const)('REQ-HEAVEN-005 paints %s', (id) => {
    expect(terrainLook(id)).toEqual({
      background: `/hex-assets/board-hexes/${id}-hex.png`,
      sprite: null,
    });
  });

  it('REQ-RT-082 paints stone with the grey stone hex and no sprite', () => {
    expect(terrainLook('stone')).toEqual({
      background: '/hex-assets/board-hexes/stone-hex.png',
      sprite: null,
    });
  });

  it('only points at sprite files that exist in public/', () => {
    for (const id of CELL_TYPE_IDS) {
      const look = terrainLook(id);
      for (const url of [look?.background, look?.sprite]) {
        if (url) expect(existsSync(path.join(PUBLIC_DIR, url)), url).toBe(true);
      }
    }
  });
});
