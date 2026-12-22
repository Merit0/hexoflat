import { describe, expect, it } from 'vitest';
import { drawnDelveEntrances } from '../content/boards/delve-entrance-spots';
import { DELVE_PROFILES } from '../content/delves';

describe('silesia cave entrances', () => {
  it('has one entrance per profile, at the drawn hexes', () => {
    expect(drawnDelveEntrances()).toEqual([
      {
        locationKey: 'silesia',
        hex: { columnIndex: 10, rowIndex: 3 },
        profileId: 'silesia-cave-north',
      },
      {
        locationKey: 'silesia-north',
        hex: { columnIndex: 13, rowIndex: 11 },
        profileId: 'silesia-cave-west',
      },
      {
        locationKey: 'silesia-south',
        hex: { columnIndex: 11, rowIndex: 3 },
        profileId: 'silesia-cave-south',
      },
    ]);
    expect(drawnDelveEntrances()).toHaveLength(DELVE_PROFILES.length);
  });
});
