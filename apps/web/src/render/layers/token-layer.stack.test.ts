import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Container } from 'pixi.js';
import { heroTokenAt, tokenPileAt } from '@/test-support/board-fixtures';
import { createTokenLayer, type TokenLayer } from './token-layer';

vi.mock('@/render/texture-cache', async () => {
  const { Texture } = await import('pixi.js');
  return {
    getTexture: () => Texture.EMPTY,
    onTextureReady: () => () => {},
    textureSettled: () => Promise.resolve(),
  };
});

const CELL = { columnIndex: 5, rowIndex: 4 };
const hero = heroTokenAt({ columnIndex: 5, rowIndex: 5 });

let world: Container;
let layer: TokenLayer;
const nodes = () => [...world.children[0].children];
const shown = () => nodes().filter(({ visible }) => visible);

beforeEach(() => {
  world = new Container();
  layer = createTokenLayer(world);
});
afterEach(() => layer.destroy());

it('REQ-RT-103 a stack of five draws the same as one boulder', () => {
  const boulders = tokenPileAt('boulder', 5, CELL);
  layer.syncTokens(boulders.slice(0, 1));
  const [single] = shown();
  const look = {
    position: { x: single.x, y: single.y },
    bounds: single.getLocalBounds().rectangle.clone(),
  };

  layer.syncTokens(boulders);

  expect(nodes()).toHaveLength(5);
  expect(shown()).toEqual([nodes()[4]]);
  const [top] = shown();
  expect(top.position).toMatchObject(look.position);
  expect(top.getLocalBounds().rectangle).toEqual(look.bounds);
});

it('REQ-RT-104 TAKE uncovers the next boulder until only the ground is left', () => {
  const boulders = tokenPileAt('boulder', 5, CELL);
  layer.syncTokens(boulders);
  const roots = nodes();
  for (const left of [4, 3, 2, 1]) {
    layer.syncTokens(boulders.slice(0, left));
    expect(nodes()).toEqual(roots.slice(0, left));
    expect(shown()).toEqual([roots[left - 1]]);
  }

  layer.syncTokens([]);
  expect(nodes()).toHaveLength(0);
});

it('REQ-RT-105 another board and a repeated snapshot leave no old tokens', () => {
  const pile = [...tokenPileAt('boulder', 3, CELL), hero];
  layer.syncTokens(pile, 'silesia');
  const before = nodes();
  layer.syncTokens(pile, 'silesia');
  expect(nodes()).toEqual(before);

  layer.syncTokens([hero], 'camping');
  expect(before.every(({ destroyed }) => destroyed)).toBe(true);
  expect(nodes()).toHaveLength(1);
});
