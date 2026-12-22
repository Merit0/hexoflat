import { describe, expect, it } from 'vitest';
import { BOARD_TABLE_RULES } from '../content/board-rules.content';
import { atlasNeighbour } from '../content/boards/atlas';
import { STATIC_DRAWINGS } from '../content/boards/index';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import type { LocationKey } from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { landingBehindExit, lintSeam, mirrorAcrossSeam, seamArrivalHex } from './board-seams';
import { EXIT_SIDES, type ExitSide } from './exits';

const drawing = (id: string) => STATIC_DRAWINGS.find((candidate) => candidate.id === id)!;
const mapOf = (key: LocationKey) => MapRegistry.get(key).create({ boardId: 'test', seed: '' }).map;
const hex = (columnIndex: number, rowIndex: number) => ({ columnIndex, rowIndex });

const seams = STATIC_DRAWINGS.flatMap((here) =>
  EXIT_SIDES.flatMap((side) => {
    const there = atlasNeighbour(here.id, side);
    return there ? [{ here: here.id, side, there }] : [];
  }),
);

function withRow(id: string, rowIndex: number, row: string) {
  const source = drawing(id);
  return { id, rows: source.rows.map((line, index) => (index === rowIndex ? row : line)) };
}

function arrivalOn(key: LocationKey, exitAt: IHexCoordinates, side: ExitSide) {
  const map = mapOf(key);
  return seamArrivalHex(map, map, exitAt, side);
}

describe('REQ-BOARD-013 boards that touch share one edge line', () => {
  it('REQ-BOARD-013 the atlas has a seam on every side of the centre board', () => {
    expect(seams.filter(({ here }) => here === 'silesia').map(({ side }) => side)).toEqual([
      'N',
      'S',
      'W',
      'E',
    ]);
  });

  it.each(seams)('REQ-BOARD-013 seam $here $side matches $there', ({ here, side, there }) => {
    expect(lintSeam(drawing(here), drawing(there), side)).toEqual([]);
  });

  it('REQ-BOARD-013 flags a cell that differs, open ground on the line and an exit walled in', () => {
    const centre = drawing('silesia');
    const differs = withRow('silesia-north', 16, '^ ^ ^ ^ ^ ^ ^ ^ > ^ ^ ^ ^ ^ ^ ^ ^ ^');
    expect(lintSeam(centre, differs, 'N').join('\n')).toMatch(/cell 1:0 is "=" here, "\^" there/);

    const open = withRow('silesia', 0, '~ = = = ^ ^ ^ . > ^ ^ ^ ^ ^ ^ ^ ^ ~');
    const openThere = withRow('silesia-north', 16, '^ = = = ^ ^ ^ . > ^ ^ ^ ^ ^ ^ ^ ^ ^');
    expect(lintSeam(open, openThere, 'N').join('\n')).toMatch(/cell 7:0 is open ground/);

    const walled = withRow('silesia-north', 15, ' ^ = = = K K K K K K K K K K K K K ^');
    expect(lintSeam(centre, walled, 'N').join('\n')).toMatch(/exit 8:16 has no ground behind it/);
  });
});

describe('REQ-BOARD-013 crossing a seam', () => {
  it('REQ-BOARD-013 mirrors the edge hex onto the matching line of the next board', () => {
    const size = { width: 18, height: 17 };
    expect(mirrorAcrossSeam(hex(8, 0), 'N', size)).toEqual(hex(8, 16));
    expect(mirrorAcrossSeam(hex(8, 16), 'S', size)).toEqual(hex(8, 0));
    expect(mirrorAcrossSeam(hex(0, 7), 'W', size)).toEqual(hex(17, 7));
    expect(mirrorAcrossSeam(hex(17, 9), 'E', size)).toEqual(hex(0, 9));
  });

  it.each([
    ['silesia-north', hex(8, 0), 'N', hex(8, 15)],
    ['silesia-south', hex(8, 16), 'S', hex(8, 1)],
    ['silesia', hex(8, 16), 'S', hex(8, 1)],
    ['silesia', hex(8, 0), 'N', hex(8, 15)],
  ] as const)(
    'REQ-BOARD-013 into %s from %o going %s lands straight past the matching exit',
    (key, from, side, landing) => {
      expect(arrivalOn(key, from, side as ExitSide)).toEqual(landing);
    },
  );

  it.each([7, 8, 9])(
    'REQ-BOARD-013 each of the three side passage hexes on row %i keeps its row across both seams',
    (rowIndex) => {
      expect(arrivalOn('silesia-west', hex(0, rowIndex), 'W')).toEqual(hex(16, rowIndex));
      expect(arrivalOn('silesia', hex(17, rowIndex), 'E')).toEqual(hex(1, rowIndex));
      expect(arrivalOn('silesia-east', hex(17, rowIndex), 'E')).toEqual(hex(1, rowIndex));
      expect(arrivalOn('silesia', hex(0, rowIndex), 'W')).toEqual(hex(16, rowIndex));
    },
  );

  it('REQ-BOARD-013 finds no landing where the next board has no exit', () => {
    expect(arrivalOn('silesia', hex(3, 16), 'S')).toBeNull();
    expect(landingBehindExit(mapOf('silesia'), hex(5, 5), 'N')).toBeNull();
  });

  it('REQ-BOARD-013 has a table rule', () => {
    expect(BOARD_TABLE_RULES.seam).toBe(
      'Two touching boards share their edge line; step onto any passage hex of it and go on from the hex just past it on the next board.',
    );
  });
});
