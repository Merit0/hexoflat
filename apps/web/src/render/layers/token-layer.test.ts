import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container } from 'pixi.js';
import { calcHexPixelPosition } from '@hexoflat/engine/utils/hex-utils';
import { HEX_WORLD_SIZE } from '@/render/board-camera';
import { getTexture } from '@/render/texture-cache';
import { heroTokenAt } from '@/test-support/board-fixtures';
import { createTokenLayer, type TokenLayer } from './token-layer';

vi.mock('@/render/texture-cache', async () => {
  const { Texture } = await import('pixi.js');
  return { getTexture: vi.fn(() => Texture.EMPTY), onTextureReady: () => () => {} };
});

const HERO = { columnIndex: 2, rowIndex: 2 };
const NEXT_HEX = { columnIndex: 3, rowIndex: 2 };
const hero = heroTokenAt(HERO);
const tree = {
  ...heroTokenAt({ columnIndex: 5, rowIndex: 1 }),
  id: 'tree-1',
  kind: 'tree',
};

let world: Container;
let layer: TokenLayer;

const drawn = () => world.children[0].children;
const pixelsOf = (coordinates: typeof HERO) =>
  calcHexPixelPosition({ coordinates }, HEX_WORLD_SIZE.w, HEX_WORLD_SIZE.h);

beforeEach(() => {
  vi.mocked(getTexture).mockClear();
  world = new Container();
  layer = createTokenLayer(world);
});

afterEach(() => layer.destroy());

describe('the token layer', () => {
  it('draws the hero with the sprite of its token kind', () => {
    layer.syncTokens([hero]);

    expect(vi.mocked(getTexture)).toHaveBeenCalledWith('/hero-asssets/human-hex.png');
    expect(drawn()).toHaveLength(1);
    expect(drawn()[0].position).toMatchObject(pixelsOf(HERO));
  });

  it('draws every snapshot token in snapshot order', () => {
    layer.syncTokens([hero, tree]);
    const [heroRoot, treeRoot] = drawn();

    layer.syncTokens([tree, hero]);

    expect(drawn()).toEqual([treeRoot, heroRoot]);
    expect(treeRoot.position).toMatchObject(pixelsOf(tree.coordinates));
  });

  it('removes a token that left the snapshot', () => {
    layer.syncTokens([hero, tree]);

    layer.syncTokens([tree]);

    expect(drawn()).toHaveLength(1);
    expect(drawn()[0].position).toMatchObject(pixelsOf(tree.coordinates));
  });

  it('REQ-MOVE-43 interrupting a walk does not report an arrival', async () => {
    layer.syncTokens([hero]);
    const arrive = vi.fn();
    const playback = layer.playWalk(hero.id, [{ coordinates: NEXT_HEX, revealed: [] }], arrive);

    layer.syncTokens([heroTokenAt(NEXT_HEX)]);
    await playback;

    expect(arrive).not.toHaveBeenCalled();
    expect(drawn()[0].position).toMatchObject(pixelsOf(NEXT_HEX));
  });
});
