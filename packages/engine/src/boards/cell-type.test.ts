import { describe, expect, it } from 'vitest';
import HexMapModel from '../map/models/hex-map-model';
import { HexTileModel } from '../map/models/hex-tile-model';
import { CELL_TYPE_IDS, type CellTypeId } from './cell-type';

function boardOf(cellType: CellTypeId): HexMapModel {
  const cell = new HexTileModel({ coordinates: { columnIndex: 0, rowIndex: 0 }, cellType });
  return new HexMapModel({
    id: 'board-1',
    mapId: 'silesia',
    width: 18,
    height: 17,
    cells: [cell],
  });
}

describe('REQ-BOARD-CELL-01 a board accepts only the listed cell types', () => {
  it.each(CELL_TYPE_IDS)('REQ-BOARD-CELL-01 accepts %s', (id) => {
    expect(boardOf(id).cells[0].cellType).toBe(id);
  });

  it('REQ-BOARD-CELL-01 rejects an unknown cell type', () => {
    expect(() => boardOf('lava' as CellTypeId)).toThrow(
      expect.objectContaining({ name: 'BoardInvalidError', code: 'CELL_TYPE_UNKNOWN' }) as Error,
    );
  });
});

describe('REQ-BOARD-CELL-02 the list of cell types is fixed', () => {
  it('REQ-BOARD-CELL-02 writing to the list throws TypeError', () => {
    const list = CELL_TYPE_IDS as unknown as string[];

    expect(() => list.push('lava')).toThrow(TypeError);
  });

  it('REQ-BOARD-CELL-02 the list has no duplicates', () => {
    expect(new Set(CELL_TYPE_IDS).size).toBe(CELL_TYPE_IDS.length);
  });
});
