import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../utils/hash/sha256';
import { createTreasureField } from './treasure-field-test-setup';
import { tokenIdOn, tokenOn } from '../world/token-commands';

describe('saved Treasure Seeker geometry', () => {
  it.each(['same', 'seed-secret', 'quest-seed'])(
    'preserves legacy floor and start for %s',
    (seed) => {
      const { floor, start } = createTreasureField(seed);
      expect(sha256Hex(JSON.stringify({ floor, start }))).toMatchSnapshot();
    },
  );

  it.skip('records the public footprint of the 32×24 ring field', () => {
    const field = createTreasureField('quest-seed');
    const visible = field.map.tiles.map((tile) => ({
      hex: tile.coordinates,
      region: tile.regionId,
      object: tokenOn(field.map, tile)?.hexobjectKey,
    }));
    const outside = visible.filter(({ hex }) => hex.columnIndex >= 18 || hex.rowIndex >= 17);
    const columns = visible.map(({ hex }) => hex.columnIndex);
    const rows = visible.map(({ hex }) => hex.rowIndex);
    expect({
      columns: [Math.min(...columns), Math.max(...columns)],
      rows: [Math.min(...rows), Math.max(...rows)],
      visible: visible.length,
      outsideFloor: outside.filter(({ region }) => region === 'field').length,
      outsideBorder: outside.filter(({ region }) => region === 'border').length,
      start: field.start,
      exit: field.exit,
      footprint: sha256Hex(JSON.stringify(visible)),
    }).toMatchSnapshot();
  });
});

it.skip('pipeline owns real floor, border objects and a replacement door next to the start', () => {
  const field = createTreasureField('quest-seed');
  const floor = field.map.tiles.filter((tile) => tile.regionId === 'field');
  const border = field.map.tiles.filter((tile) => tile.regionId === 'border');
  expect(floor).toHaveLength(field.floor.length);
  expect(floor.every((tile) => tokenIdOn(field.map, tile) === null)).toBe(true);
  expect(border).toHaveLength(42);
  const doors = border.filter(
    (tile) => tokenOn(field.map, tile)?.hexobjectKey === 'camping-entrance',
  );
  expect(doors).toHaveLength(1);
  expect(doors[0].coordinates).toEqual(field.exit);
  expect(
    field.map.tiles.every(
      (tile) => tile.hexBackgroundImagePath === '/hex-assets/board-hexes/stone-hex.png',
    ),
  ).toBe(true);
  expect(field.descriptor).toMatchObject({ kind: 'RECIPE', recipeId: 'treasure-seeker-map' });
});
