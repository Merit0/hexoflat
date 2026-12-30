import { describe, expect, it } from 'vitest';
import { DEFAULT_CELL_TYPE, CELL_TYPE_IDS } from './cell-type';
import { TERRAIN, isTerrainAlwaysVisible, isTerrainPassable, terrainFromSymbol } from './terrain';

describe('TERRAIN registry', () => {
  it('TERRAIN every drawable id has a unique symbol', () => {
    const symbols = CELL_TYPE_IDS.map((id) => TERRAIN[id].symbol).filter((s) => s !== null);
    expect(new Set(symbols).size).toBe(symbols.length);
  });

  it('TERRAIN:rubble, TERRAIN:ledge and TERRAIN:oil cannot be drawn and stay passable', () => {
    for (const id of ['rubble', 'ledge', 'oil'] as const) {
      expect(TERRAIN[id].symbol).toBeNull();
      expect(isTerrainPassable(id)).toBe(true);
    }
  });

  it('TERRAIN:ground is passable and the default; TERRAIN:mountain and TERRAIN:water block', () => {
    expect(isTerrainPassable(undefined)).toBe(true);
    expect(isTerrainPassable(DEFAULT_CELL_TYPE)).toBe(true);
    expect(isTerrainPassable('mountain')).toBe(false);
    expect(isTerrainPassable('water')).toBe(false);
  });

  it('REQ-BOARD-FOG-03 no terrain is visible before the hero explores it', () => {
    expect(CELL_TYPE_IDS.filter(isTerrainAlwaysVisible)).toEqual([]);
  });

  it('TERRAIN:snow, TERRAIN:moss, TERRAIN:crystal and TERRAIN:marble are open coloured floor', () => {
    const drawn = { '*': 'snow', ':': 'moss', '%': 'crystal', '+': 'marble' };
    for (const [symbol, id] of Object.entries(drawn)) {
      expect(terrainFromSymbol(symbol)).toBe(id);
      expect(TERRAIN[id as keyof typeof TERRAIN]).toMatchObject({
        passable: true,
        alwaysVisible: false,
      });
    }
  });

  it('TERRAIN maps drawing symbols back to non-ground terrain', () => {
    expect(terrainFromSymbol('^')).toBe('mountain');
    expect(terrainFromSymbol('=')).toBe('water');
    expect(terrainFromSymbol('.')).toBeNull();
    expect(terrainFromSymbol('#')).toBeNull();
  });
});
