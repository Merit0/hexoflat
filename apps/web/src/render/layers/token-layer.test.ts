import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container } from 'pixi.js';
import { calcHexPixelPosition } from '@hexoflat/engine/utils/hex-utils';
import { HEX_WORLD_SIZE } from '@/render/board-camera';
import { getTexture } from '@/render/texture-cache';
import { heroTokenAt } from '@/test-support/board-fixtures';
import { createTokenLayer, type TokenLayer } from './token-layer';

vi.mock('@/render/texture-cache', async () => {
  const { Texture } = await import('pixi.js');
  return {
    getTexture: vi.fn(() => Texture.EMPTY),
    onTextureReady: () => () => {},
    textureSettled: () => Promise.resolve(),
  };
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
  it('REQ-RETURN-011 loads the frame and the vortex for a return portal', () => {
    layer.syncTokens([{ ...tree, kind: 'hero-portal-endpoint' }]);
    expect(getTexture).toHaveBeenCalledWith(
      '/hex-assets/hex-constructs/hero-portal/portal-runes-frame.png',
    );
    expect(getTexture).toHaveBeenCalledWith(
      '/hex-assets/hex-constructs/hero-portal/portal-runes-vortex.png',
    );
  });

  it('REQ-HEAVEN-005 loads the wings and the golden vortex for the heaven portal', () => {
    layer.syncTokens([{ ...tree, kind: 'heaven-portal' }]);
    const folder = '/hex-assets/hex-constructs/heaven/heaven-portal';
    expect(getTexture).toHaveBeenCalledWith(`${folder}/heaven-portal.png`);
    expect(getTexture).toHaveBeenCalledWith(`${folder}/heaven-portal-vortex.png`);
  });

  it('REQ-RETURN-015 keeps the fading portal on the board until its fade ends', () => {
    const portal = { ...tree, kind: 'hero-portal-endpoint' };
    layer.syncTokens([hero, portal]);
    const root = drawn()[1];
    layer.syncTokens([hero]);
    expect(root.destroyed).toBe(false);
    expect(drawn()).toContain(root);
  });

  it('REQ-RETURN-017 clears a fading portal when the board changes', () => {
    layer.syncTokens([hero, { ...tree, kind: 'hero-portal-endpoint' }], 'camp');
    layer.syncTokens([hero], 'camp');
    layer.syncTokens([hero], 'silesia');
    expect(drawn()).toHaveLength(1);
  });

  it('REQ-RETURN-016 starts the hero at the portal centre on arrival', () => {
    layer.syncTokens([hero]);
    const playback = layer.exitPortal(hero.id, NEXT_HEX);
    expect(drawn().at(-1)?.position).toMatchObject(pixelsOf(NEXT_HEX));
    expect(drawn().at(-1)?.alpha).toBe(0);
    layer.syncTokens([hero]);
    return playback;
  });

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

  it('REQ-TS-029 a turned token is drawn as the kind it shows', () => {
    const portal = '/hex-assets/hex-constructs/heaven/heaven-portal/heaven-portal.png';
    layer.syncTokens([{ ...tree, face: 'FRONT' }]);
    const front = drawn()[0];
    expect(getTexture).not.toHaveBeenCalledWith(portal);

    layer.syncTokens([{ ...tree, face: 'BACK', activeKind: 'heaven-portal' }]);

    expect(getTexture).toHaveBeenCalledWith(portal);
    expect(drawn()).toHaveLength(1);
    expect(drawn()[0]).not.toBe(front);
  });

  it('REQ-TF-079 draws one node for each boulder of a stack and drops only the removed one', () => {
    const boulders = ['', '#1', '#2', '#3', '#4'].map((slot) => ({
      ...tree,
      id: `silesia:5:1${slot}`,
      kind: 'boulder',
    }));
    layer.syncTokens([hero, ...boulders]);
    const nodes = [...drawn()];
    expect(nodes).toHaveLength(6);

    layer.syncTokens([hero, ...boulders.slice(0, 4)]);

    expect(drawn()).toEqual(nodes.slice(0, 5));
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
