import { expect, it, vi } from 'vitest';
import { Container } from 'pixi.js';
import { createHeroLayer } from './hero-layer';

vi.mock('@/render/texture-cache', async () => {
  const { Texture } = await import('pixi.js');
  return { getTexture: () => Texture.EMPTY, onTextureReady: () => () => {} };
});

const SIZE = { w: 83, h: 96 };
const HERO = { columnIndex: 2, rowIndex: 2 };
const NEXT_HEX = { columnIndex: 3, rowIndex: 2 };

function setup() {
  const world = new Container();
  const layer = createHeroLayer({ worldContainer: world, getTileSize: () => SIZE });
  layer.syncHero(HERO);
  return { layer };
}

it('REQ-MOVE-43 interrupting a walk tween does not report an arrival', async () => {
  const { layer } = setup();
  const arrive = vi.fn();
  const playback = layer.playWalk([{ coordinates: NEXT_HEX, revealed: [] }], arrive);

  layer.placeHero(NEXT_HEX);
  await playback;

  expect(arrive).not.toHaveBeenCalled();
  layer.destroy();
});
