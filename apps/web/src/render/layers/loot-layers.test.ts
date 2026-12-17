import { expect, it, vi } from 'vitest';
import { Container, Texture } from 'pixi.js';
import { EMPTY_FIELD } from '@/services/quests/quest-field-model';
import { createQuestNumbersLayer, EMPTY_CHEST_ALPHA } from './quest-numbers-layer';

vi.mock('@/render/texture-cache', () => ({
  getTexture: () => Texture.WHITE,
  onTextureReady: () => () => {},
}));

it('REQ-QST-014 dims an emptied chest on the quest board', () => {
  const world = new Container();
  const layer = createQuestNumbersLayer({
    worldContainer: world,
    tileSize: { w: 60, h: 60 },
    positionOf: () => ({ x: 0, y: 0 }),
    floorSprite: '/floor.png',
  });

  layer.sync({
    ...EMPTY_FIELD,
    chest: { columnIndex: 1, rowIndex: 1 },
    chestEmpty: true,
  });

  const [field] = world.children;
  const [, marks] = field.children;
  const [chest] = marks.children;
  const [, sprite] = chest.children;
  expect(sprite.alpha).toBe(EMPTY_CHEST_ALPHA);

  layer.destroy();
  world.destroy();
});
