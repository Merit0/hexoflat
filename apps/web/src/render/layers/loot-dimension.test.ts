import { Container } from 'pixi.js';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ETokenType } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { baseTestToken, uniqueTestToken } from '@/test-support/token-fixtures';
import { tokenLightUrl, tokenSpriteUrl } from '@/render/token-look';
import { EMPTY_FIELD } from '@/services/quests/quest-field-model';
import { getTexture } from '@/render/texture-cache';
import { createQuestNumbersLayer } from './quest-numbers-layer';

vi.mock('@/render/texture-cache', async () => {
  const { Texture } = await import('pixi.js');
  return { getTexture: vi.fn(() => Texture.EMPTY), onTextureReady: vi.fn(() => vi.fn()) };
});

beforeEach(() => vi.clearAllMocks());

describe('loot sprites retain token ownership', () => {
  it('updates quest loot when the concrete token changes but its generic key stays the same', () => {
    const world = new Container();
    const layer = createQuestNumbersLayer({
      worldContainer: world,
      tileSize: { w: 60, h: 54 },
      positionOf: () => ({ x: 0, y: 0 }),
      floorSprite: 'floor.png',
    });
    const hex = { columnIndex: 1, rowIndex: 1 };
    const base = baseTestToken('sword', ETokenType.GLOOM);
    const alien = uniqueTestToken('last-verdict');
    for (const token of [base, alien]) {
      layer.sync({
        ...EMPTY_FIELD,
        collect: true,
        ground: [{ hex, itemKey: 'sword', amount: 1, token }],
      });
      expect(getTexture).toHaveBeenCalledWith(tokenSpriteUrl(token));
      expect(getTexture).toHaveBeenCalledWith(tokenLightUrl(token));
    }
    layer.destroy();
    world.destroy({ children: true });
  });
});
