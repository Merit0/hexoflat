import { expect, it, vi } from 'vitest';
import { Container, Texture } from 'pixi.js';
import type { ClientCellView } from '@hexoflat/engine/world/server-world';
import type { DepletedResources } from '@/services/world/depleted-resources';
import { onTextureReady } from '@/render/texture-cache';
import { createTilesLayer } from './tiles-layer';

const ART = '/hex-assets/hex-resources/rock-token-image.png';
const release = vi.hoisted(() => vi.fn<(path: string) => void>());

vi.mock('@/render/texture-cache', () => ({
  getTexture: () => Texture.WHITE,
  onTextureReady: vi.fn((path: string) => () => release(path)),
}));

const mountain: ClientCellView = {
  kind: 'revealed',
  coordinates: { columnIndex: 7, rowIndex: 0 },
  cellType: 'mountain',
  mapConnector: null,
  background: '/ground.png',
};
const DEPLETED: DepletedResources = new Map([['7:0', 'boulder']]);

it('REQ-RT-113 REQ-DB-023 a depleted mountain shows the boulder art at 55% brightness once and releases it', () => {
  const layer = createTilesLayer({ worldContainer: new Container(), onCellClick: vi.fn() });
  const [plain, relief] = [2, 3];
  const childrenOfTile = () => layer.container.children[0].children;
  layer.syncCells([mountain], 'mist');
  expect(childrenOfTile()).toHaveLength(plain);

  layer.syncCells([mountain], 'mist', DEPLETED);
  const art = childrenOfTile()[2];
  layer.syncCells([mountain], 'mist', DEPLETED);
  expect(childrenOfTile()).toHaveLength(relief);
  expect(childrenOfTile().map(({ tint }) => tint)).toEqual([0xffffff, 0xffffff, 0x8c8c8c]);
  expect(childrenOfTile()[2]).toBe(art);
  expect(vi.mocked(onTextureReady).mock.calls.filter(([path]) => path === ART)).toHaveLength(1);

  layer.syncCells([mountain], 'mist');
  expect(childrenOfTile()).toHaveLength(plain);
  expect(art.destroyed).toBe(true);
  expect(release).toHaveBeenCalledWith(ART);

  layer.syncCells([mountain], 'mist', DEPLETED);
  release.mockClear();
  layer.destroy();
  expect(release).toHaveBeenCalledWith(ART);
});
