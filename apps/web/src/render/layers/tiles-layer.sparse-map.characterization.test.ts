import { beforeEach, expect, it, vi } from 'vitest';
import { Container, EventBoundary, FederatedPointerEvent, Texture } from 'pixi.js';
import type { ClientCellView } from '@hexoflat/engine/world/server-world';
import { getTexture } from '@/render/texture-cache';
import { createTilesLayer } from './tiles-layer';

vi.mock('@/render/texture-cache', () => ({
  getTexture: vi.fn(() => Texture.WHITE),
  onTextureReady: () => () => {},
}));

function groundAt(
  columnIndex: number,
  rowIndex: number,
): Extract<ClientCellView, { kind: 'revealed' }> {
  return {
    kind: 'revealed',
    coordinates: { columnIndex, rowIndex },
    cellType: 'ground',
    mapConnector: null,
    regionId: null,
    background: '/ground.png',
  };
}

beforeEach(() => vi.clearAllMocks());

it('REQ-GEN-FOG-08 creates one node per snapshot cell on a sparse board', () => {
  const layer = createTilesLayer({ worldContainer: new Container(), onCellClick: vi.fn() });
  const cells = [groundAt(0, 0), groundAt(4, 4), groundAt(2, 2)];

  layer.syncCells(cells, 'clouds');

  expect(layer.container.children).toHaveLength(cells.length);
  layer.destroy();
});

it('REQ-GEN-FOG-08 removes nodes for coordinates missing in a replacement snapshot', () => {
  const layer = createTilesLayer({ worldContainer: new Container(), onCellClick: vi.fn() });
  const cell = groundAt(0, 0);
  layer.syncCells([cell, groundAt(4, 4)], 'clouds');

  layer.syncCells([cell], 'clouds');

  expect(layer.container.children).toHaveLength(1);
  layer.destroy();
});

it('REQ-GEN-FOG-08 draws the supplied background for ordinary ground', () => {
  const layer = createTilesLayer({ worldContainer: new Container(), onCellClick: vi.fn() });
  const cell = groundAt(0, 0);

  layer.syncCells([cell], 'clouds');

  expect(getTexture).toHaveBeenCalledExactlyOnceWith(cell.background);
  layer.destroy();
});

it('REQ-GEN-FOG-08 draws the water background for a water cell', () => {
  const layer = createTilesLayer({ worldContainer: new Container(), onCellClick: vi.fn() });

  layer.syncCells([{ ...groundAt(0, 0), cellType: 'water' }], 'clouds');

  expect(getTexture).toHaveBeenCalledExactlyOnceWith('/hex-assets/board-hexes/water-hex.png');
  layer.destroy();
});

it.each([
  ['clouds', '/hex-assets/hex-effects/cloud-hex.png'],
  ['mist', '/hex-assets/hex-effects/fog-hex.png'],
] as const)('REQ-GEN-FOG-08 draws hidden cells with %s fog', (look, image) => {
  const layer = createTilesLayer({ worldContainer: new Container(), onCellClick: vi.fn() });

  layer.syncCells([{ kind: 'hidden', coordinates: { columnIndex: 0, rowIndex: 0 } }], look);

  expect(getTexture).toHaveBeenCalledExactlyOnceWith(image);
  layer.destroy();
});

it('REQ-GEN-FOG-08 changes the fog texture when a hidden coordinate is reused across boards', () => {
  const layer = createTilesLayer({ worldContainer: new Container(), onCellClick: vi.fn() });
  const hidden = { kind: 'hidden', coordinates: { columnIndex: 0, rowIndex: 0 } } as const;
  layer.syncCells([hidden], 'clouds');
  vi.mocked(getTexture).mockClear();

  layer.syncCells([hidden], 'mist');

  expect(getTexture).toHaveBeenCalledExactlyOnceWith('/hex-assets/hex-effects/fog-hex.png');
  layer.destroy();
});

it('REQ-GEN-FOG-08 ignores taps on hidden cells', () => {
  const onCellClick = vi.fn();
  const layer = createTilesLayer({ worldContainer: new Container(), onCellClick });
  layer.syncCells([{ kind: 'hidden', coordinates: { columnIndex: 0, rowIndex: 0 } }], 'clouds');

  layer.container.children[0].emit('pointertap', new FederatedPointerEvent(new EventBoundary()));

  expect(onCellClick).not.toHaveBeenCalled();
  layer.destroy();
});
