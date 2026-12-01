import { describe, expect, it } from 'vitest';
import { drawnDelveEntrances } from './delve-entrance-spots';

describe('the cave entrances drawn on the surface boards', () => {
  it('knows the drawn entrances by location', () => {
    expect(drawnDelveEntrances('silesia')).toEqual([
      {
        locationKey: 'silesia',
        hex: { columnIndex: 10, rowIndex: 3 },
        profileId: 'silesia-cave-north',
      },
    ]);
    expect(drawnDelveEntrances('silesia-north')).toEqual([
      {
        locationKey: 'silesia-north',
        hex: { columnIndex: 13, rowIndex: 11 },
        profileId: 'silesia-cave-west',
      },
    ]);
    expect(drawnDelveEntrances('silesia-south')).toEqual([
      {
        locationKey: 'silesia-south',
        hex: { columnIndex: 11, rowIndex: 3 },
        profileId: 'silesia-cave-south',
      },
    ]);
    expect(drawnDelveEntrances('silesia-west')).toEqual([]);
    expect(drawnDelveEntrances('silesia-east')).toEqual([]);
  });
});
