import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Container, Ticker } from 'pixi.js';
import { calcHexPixelPosition } from '@hexoflat/engine/utils/hex-utils';
import { HEX_WORLD_SIZE } from '@/render/board-camera';
import { renderStats } from '@/render/render-stats';
import { FLIP_DURATION_MS } from '@/render/token-flip';
import type { BoardSnapshot } from '@/services/world/board-snapshot';
import { isTokenFlipping } from '@/services/world/token-flips';
import { heroTokenAt } from '@/test-support/board-fixtures';
import { createTokenLayer, type TokenLayer } from './token-layer';

const textures = vi.hoisted(() => ({ settled: vi.fn<() => Promise<void>>() }));
vi.mock('@/render/texture-cache', async () => {
  const { Texture } = await import('pixi.js');
  return {
    getTexture: () => Texture.EMPTY,
    onTextureReady: () => () => {},
    textureSettled: textures.settled,
  };
});

const CELL = { columnIndex: 5, rowIndex: 1 };
const hero = heroTokenAt({ columnIndex: 2, rowIndex: 2 });
type View = BoardSnapshot['tokens'][number];
const pileOf = (kind: string, count: number): View[] =>
  Array.from({ length: count }, (_, index) => ({
    ...heroTokenAt(CELL),
    id: `play:t${index + 1}`,
    kind,
    face: 'FRONT',
  }));
const turned = (view: View, activeKind: string): View => ({ ...view, face: 'BACK', activeKind });

let now = 0;
let world: Container;
let layer: TokenLayer;

const drawn = () => world.children[0].children;
const spot = () => calcHexPixelPosition({ coordinates: CELL }, HEX_WORLD_SIZE.w, HEX_WORLD_SIZE.h);
const settle = async () => {
  for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
};

async function advance(ms: number): Promise<void> {
  await settle();
  now += ms;
  Ticker.shared.update(now);
  await settle();
}

function flipOnBoard() {
  const [, piece] = drawn().at(-1)!.children;
  const [, front, back] = piece.children;
  return { root: drawn().at(-1)!, piece, front, back };
}

function build() {
  world = new Container();
  layer = createTokenLayer(world);
}

beforeEach(() => {
  now = 1_000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  textures.settled.mockResolvedValue();
  build();
});

afterEach(() => {
  layer.destroy();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([
  ['tree', 'wooden-log'],
  ['boulder', 'stone'],
  ['boulder', 'diamond'],
  ['boulder', 'cave-entrance'],
])('REQ-RT-067 a %s turns over once and lies as %s', async (kind, back) => {
  const [token] = pileOf(kind, 1);
  layer.syncTokens([hero, token]);
  const frontRoot = drawn()[1];

  layer.syncTokens([hero, turned(token, back)]);
  const flip = flipOnBoard();
  const backRoot = flip.back.children[0];
  expect(flip.front.children[0]).toBe(frontRoot);
  expect([flip.front.visible, flip.back.visible]).toEqual([true, false]);
  expect(isTokenFlipping(token.id)).toBe(true);
  expect(renderStats().tokensSettled).toBe(false);

  await advance(FLIP_DURATION_MS * 0.25);
  expect(flip.piece.y).toBeLessThan(0);
  expect([flip.front.visible, flip.back.visible]).toEqual([true, false]);

  await advance(FLIP_DURATION_MS * 0.35);
  expect([flip.front.visible, flip.back.visible]).toEqual([false, true]);
  expect(flip.back.scale.x).toBeGreaterThan(0);

  await advance(FLIP_DURATION_MS * 0.41);
  expect(drawn()).toHaveLength(2);
  expect(drawn()[1]).toBe(backRoot);
  expect(backRoot.position).toMatchObject(spot());
  expect(frontRoot.destroyed).toBe(true);
  expect(flip.root.destroyed).toBe(true);
  expect(isTokenFlipping(token.id)).toBe(false);
  expect(renderStats().tokensSettled).toBe(true);
});

it('REQ-RT-068 only the top token of five turns and the others stay as they are', async () => {
  const boulders = pileOf('boulder', 5);
  layer.syncTokens([...boulders, hero]);
  const before = [...drawn()];

  layer.syncTokens([...boulders.slice(0, 4), turned(boulders[4], 'stone'), hero]);
  expect(drawn().slice(0, 5)).toEqual([...before.slice(0, 4), before[5]]);
  await advance(FLIP_DURATION_MS / 2);
  for (const root of before.slice(0, 4)) expect(root.position).toMatchObject(spot());
  expect(before.slice(0, 4).map(({ visible }) => visible)).toEqual([false, false, false, true]);
  await advance(FLIP_DURATION_MS);

  expect(drawn()).toHaveLength(6);
  expect(drawn().slice(0, 4)).toEqual(before.slice(0, 4));
  expect(drawn()[5]).toBe(before[5]);
});

it('REQ-RT-069 the taken top token uncovers the next one without a flip', () => {
  const boulders = pileOf('boulder', 2);
  const shown = [boulders[0], turned(boulders[1], 'stone')];
  layer.syncTokens(shown);
  const [below] = drawn();

  layer.syncTokens([boulders[0]]);

  expect(drawn()).toEqual([below]);
  expect(below.visible).toBe(true);
  expect(isTokenFlipping(boulders[0].id)).toBe(false);
});

it('REQ-RT-070 a board that opens with a turned token shows it without a flip', () => {
  const [boulder] = pileOf('boulder', 1);
  layer.syncTokens([boulder], 'silesia');
  layer.syncTokens([turned(boulder, 'stone')], 'silesia-again');
  expect(isTokenFlipping(boulder.id)).toBe(false);

  layer.destroy();
  build();
  layer.syncTokens([turned(boulder, 'stone')], 'silesia');
  expect(isTokenFlipping(boulder.id)).toBe(false);
  expect(drawn()[0].position).toMatchObject(spot());
});

it('REQ-RT-071 a token without two sides and an unchanged face never turn', () => {
  const [front] = pileOf('boulder', 1);
  const single = { ...hero, id: 'single', kind: 'tree' };
  layer.syncTokens([front, single]);
  const before = [...drawn()];

  layer.syncTokens([{ ...front }, { ...single }]);

  expect(drawn()).toEqual(before);
  expect(isTokenFlipping(single.id) || isTokenFlipping(front.id)).toBe(false);
});

it('REQ-RT-072 a new snapshot during the flip does not start it again', async () => {
  const [boulder] = pileOf('boulder', 1);
  const back = turned(boulder, 'stone');
  layer.syncTokens([boulder, hero]);
  layer.syncTokens([back, hero]);
  const { root } = flipOnBoard();
  await advance(FLIP_DURATION_MS / 2);

  layer.syncTokens([{ ...back }, hero]);
  expect(drawn().at(-1)).toBe(root);
  await advance(FLIP_DURATION_MS / 2 + 1);

  expect(root.destroyed).toBe(true);
  expect(drawn()).toHaveLength(2);
});

it('REQ-RT-072 a token that leaves or a board that changes ends the flip', async () => {
  const [boulder] = pileOf('boulder', 1);
  for (const [tokens, board] of [
    [[hero], 'silesia'],
    [[hero], 'camping'],
  ] as const) {
    layer.syncTokens([hero, boulder], 'silesia');
    layer.syncTokens([hero, turned(boulder, 'stone')], 'silesia');
    await advance(FLIP_DURATION_MS / 3);

    layer.syncTokens(tokens, board);
    await settle();

    expect(drawn()).toHaveLength(1);
    expect(isTokenFlipping(boulder.id)).toBe(false);
  }
});

it('REQ-RT-073 the front stays until the art of the back is ready', async () => {
  let load: () => void = () => {};
  textures.settled.mockReturnValue(new Promise<void>((resolve) => (load = resolve)));
  const [boulder] = pileOf('boulder', 1);
  layer.syncTokens([boulder]);
  layer.syncTokens([turned(boulder, 'stone')]);
  const { front, back } = flipOnBoard();

  await advance(FLIP_DURATION_MS * 2);
  expect([front.visible, back.visible]).toEqual([true, false]);

  load();
  await settle();
  await advance(FLIP_DURATION_MS * 0.6);
  expect([front.visible, back.visible]).toEqual([false, true]);
});

it('REQ-RT-074 reduced motion shows the back at once', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const [boulder] = pileOf('boulder', 1);
  layer.syncTokens([boulder]);
  const [front] = drawn();

  layer.syncTokens([turned(boulder, 'stone')]);

  expect(isTokenFlipping(boulder.id)).toBe(false);
  expect(front.destroyed).toBe(true);
  expect(drawn()).toHaveLength(1);
});
