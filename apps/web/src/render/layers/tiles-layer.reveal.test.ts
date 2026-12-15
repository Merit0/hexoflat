import { tokenOn } from '@hexoflat/engine/world/token-commands';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { Container, Sprite, Texture } from 'pixi.js';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { runTween } from '@/render/tween';
import { getTexture } from '@/render/texture-cache';
import { createTilesLayer } from './tiles-layer';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken, testBoard, testCell } from '@hexoflat/engine/world/game-boards-test-setup';
import { CONTENT } from '@hexoflat/engine/content/content-map';

vi.mock('@/render/texture-cache', () => ({
  getTexture: vi.fn(() => Texture.WHITE),
  onTextureReady: () => () => {},
}));
vi.mock('@/render/tween', async (original) => ({
  ...(await original<typeof import('@/render/tween')>()),
  runTween: vi.fn(),
}));

it('REQ-TOK-05 draws the descent placeholder once revealed and cancels the tween on unmount', () => {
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
  const descentSprite = '/hex-assets/hex-constructs/delve-descent-token-image.png';
  expect(getTexture).toHaveBeenCalledWith(descentSprite);
  expect(existsSync(resolve(__dirname, '../../../public', `.${descentSprite}`))).toBe(true);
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

it('REQ-TOK-05 the descent sprite comes from its token type, the tiles layer names none', () => {
  const descentSprite = '/hex-assets/hex-constructs/delve-descent-token-image.png';
  expect(CONTENT[HEXOBJECT_KEYS.DELVE_DESCENT].spritePath).toBe(descentSprite);
  const source = readFileSync(resolve(__dirname, 'tiles-layer.ts'), 'utf8');
  expect(source).not.toContain('DELVE_DESCENT');
  expect(source).not.toContain(descentSprite);
});
