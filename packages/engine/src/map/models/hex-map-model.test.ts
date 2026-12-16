import { describe, expect, it, vi } from 'vitest';
import HexMapModel from './hex-map-model';
import { testTokens } from '../../world/game-boards-test-setup';

const coordinates = Array.from({ length: 24 }, (_, index) => ({
  columnIndex: index % 6,
  rowIndex: Math.floor(index / 6),
}));

function backgrounds(): string[] {
  const map = testTokens().adopt(new HexMapModel());
  map.width = 6;
  map.height = 4;
  map.config = [{ initialTileImage: 'abcd', coordinates }];
  map.generateTiles();
  return map.tiles.map((tile) => tile.hexBackgroundImagePath);
}

describe('HexMapModel.generateTiles', () => {
  it('picks the tile background from the tile coordinates, never from Math.random', () => {
    const random = vi.spyOn(Math, 'random');
    const first = backgrounds();
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();

    expect(backgrounds()).toEqual(first);
    expect(new Set(first).size).toBeGreaterThan(1);
  });
});
