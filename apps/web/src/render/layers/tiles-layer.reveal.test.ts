import { tokenOn } from '@hexoflat/engine/world/token-commands';
import { expect, it, vi } from 'vitest';
import { Container, Sprite, Texture } from 'pixi.js';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { runTween } from '@/render/tween';
import { createTilesLayer } from './tiles-layer';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken, testBoard, testCell } from '@hexoflat/engine/world/game-boards-test-setup';

vi.mock('@/render/texture-cache', () => ({
  getTexture: () => Texture.WHITE,
  onTextureReady: () => () => {},
}));
vi.mock('@/render/tween', async (original) => ({
  ...(await original<typeof import('@/render/tween')>()),
  runTween: vi.fn(),
}));

it('fades in the revealed token once and cancels the tween when the board unmounts', () => {
  const cancel = vi.fn();
  vi.mocked(runTween).mockReturnValue({ done: Promise.resolve(), cancel });
  const takeObjectReveal = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
  const board = testBoard();
  const layer = createTilesLayer({
    getToken: (tile) => tokenOn(board, tile),
    worldContainer: new Container(),
    getTileSize: () => ({ w: 60, h: 60 }),
    onTileHover: () => {},
    onTileClick: () => {},
    takeObjectReveal,
  });
  const tile = testCell(board);
  tile.isRevealed = true;
  putTestToken(
    board,
    tile,
    HexObjectFactory.create(
      fixtureTokenId(HEXOBJECT_KEYS.DELVE_DESCENT, tile.coordinates),
      HEXOBJECT_KEYS.DELVE_DESCENT,
    ),
  );

  layer.syncTiles([tile]);
  const sprite = layer.container.children[0].children.at(-1) as Sprite;
  expect(sprite.alpha).toBe(0);
  vi.mocked(runTween).mock.calls[0][1](0.5);
  expect(sprite.alpha).toBeGreaterThan(0);
  expect(sprite.alpha).toBeLessThan(1);
  layer.syncTiles([tile]);
  expect(runTween).toHaveBeenCalledTimes(1);
  expect(sprite.alpha).toBeLessThan(1);
  layer.destroy();
  expect(cancel).toHaveBeenCalledOnce();
});
