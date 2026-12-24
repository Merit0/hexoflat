import { heroTokenAt } from '@/test-support/board-fixtures';
import { beforeEach, expect, it, vi } from 'vitest';
import { Container, EventBoundary, FederatedPointerEvent, Texture } from 'pixi.js';
import { CONTENT_VERSION } from '@hexoflat/engine/content/content-version';
import { DEFAULT_DROP_CONTEXT } from '@hexoflat/engine/tokens/drop-context';
import type { ClientCellView } from '@hexoflat/engine/world/server-world';
import { getTexture, onTextureReady } from '@/render/texture-cache';
import { parseBoardSnapshot, updateBoardSnapshot } from '@/services/world/board-snapshot';
import { createTilesLayer } from './tiles-layer';

vi.mock('@/render/texture-cache', () => ({
  getTexture: vi.fn(() => Texture.WHITE),
  onTextureReady: vi.fn(() => vi.fn()),
}));

const target = { columnIndex: 1, rowIndex: 0 };
const ground: Extract<ClientCellView, { kind: 'revealed' }> = {
  kind: 'revealed',
  coordinates: { columnIndex: 0, rowIndex: 0 },
  cellType: 'ground',
  mapConnector: null,
  background: '/ground.png',
};

beforeEach(() => vi.clearAllMocks());

it('REQ-GEN-FOG-08 redraws only the cells revealed by a world command', () => {
  const snapshot = parseBoardSnapshot({
    boardId: 'silesia',
    locationKey: 'silesia',
    contentVersion: CONTENT_VERSION,
    descriptor: null,
    dropContext: DEFAULT_DROP_CONTEXT,
    engagement: null,
    tools: [{ id: 'hand', kind: 'hand', slot: 'weapon' }],
    reach: [],
    tokens: [heroTokenAt(ground.coordinates)],
    cells: [
      ground,
      { kind: 'hidden', coordinates: target },
      { kind: 'hidden', coordinates: { columnIndex: 2, rowIndex: 0 } },
    ],
  });
  const revealed = { ...ground, coordinates: target, background: '/revealed.png' };
  const layer = createTilesLayer({ worldContainer: new Container(), onCellClick: vi.fn() });
  layer.syncCells(snapshot.cells, 'clouds');
  vi.mocked(getTexture).mockClear();

  const updated = updateBoardSnapshot(snapshot, {
    reach: snapshot.reach,
    revealed: [revealed],
    hero: null,
  });
  layer.syncCells(updated.cells, 'clouds');

  expect(vi.mocked(getTexture).mock.calls).toEqual([[revealed.background]]);
  layer.destroy();
});

it('REQ-GEN-FOG-08 releases the fog texture subscription when a cell is revealed', () => {
  const releaseFogTexture = vi.fn();
  vi.mocked(onTextureReady).mockReturnValueOnce(releaseFogTexture);
  const layer = createTilesLayer({ worldContainer: new Container(), onCellClick: vi.fn() });
  layer.syncCells([{ kind: 'hidden', coordinates: ground.coordinates }], 'mist');

  layer.syncCells([ground], 'mist');

  expect(releaseFogTexture).toHaveBeenCalledOnce();
  layer.destroy();
});

it('REQ-GEN-FOG-08 accepts a tap on a cell as soon as it is revealed', () => {
  const onCellClick = vi.fn();
  const layer = createTilesLayer({ worldContainer: new Container(), onCellClick });
  layer.syncCells([{ kind: 'hidden', coordinates: ground.coordinates }], 'mist');
  const [hex] = layer.container.children;

  layer.syncCells([ground], 'mist');
  hex.emit('pointertap', new FederatedPointerEvent(new EventBoundary()));

  expect(onCellClick.mock.calls).toEqual([[ground]]);
  layer.destroy();
});
