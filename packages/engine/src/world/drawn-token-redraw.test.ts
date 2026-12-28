import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatBoardRow, parseBoardRows } from '../boards/board-rows';
import { runBoardPipeline } from '../board-setup/pipeline/run-board-pipeline';
import { staticRecipe } from '../content/boards/recipes/static-recipe';
import { type LegendEntry, type StaticBoardDrawing } from '../content/boards/schemas';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type * as LocationKeys from '../registry/location-key';
import { MapRegistry } from '../registry/world-map-registry';
import { hexDistance, parseCoordinateKey } from '../utils/hex-utils';
import { type DrawnTokenChange } from './drawn-token-changes';
import {
  TREE,
  ROCK,
  PORTAL,
  FREE,
  FAR_FREE,
  idAt,
  silesia,
  opened,
  reload,
  tokenAt,
  remove,
  change,
  kindsOn,
  removal,
  savedWith,
} from './drawn-token-test-setup';
import { croupierOf } from './game-boards';
import { heroCellOf } from './hero-presence';
import { takeHeroAway, teleportHero } from './hero-presence-test-setup';
import { SaveDocumentInvalidError } from './save-document-error';
import { type SavedBoard } from './saved-board';
import { storedBoardOf } from './saved-board-test-setup';

const redrawn = vi.hoisted((): { drawing: StaticBoardDrawing | null } => ({ drawing: null }));

vi.mock('../registry/location-key', async (importOriginal) => {
  const real = await importOriginal<typeof LocationKeys>();
  return {
    ...real,
    locationRow: (key: string) =>
      key === 'silesia' && redrawn.drawing
        ? { ...real.locationRow(key), drawing: redrawn.drawing }
        : real.locationRow(key),
  };
});

const realGet = MapRegistry.get.bind(MapRegistry);

function redraw(edits: Record<string, string>, legend: Record<string, LegendEntry> = {}): void {
  const real = realGet('silesia');
  const grid = parseBoardRows(real.staticDrawing!.rows);
  for (const [cell, symbol] of Object.entries(edits)) {
    const { columnIndex, rowIndex } = parseCoordinateKey(cell);
    grid[rowIndex][columnIndex] = symbol;
  }
  const drawing: StaticBoardDrawing = {
    ...real.staticDrawing!,
    legend: { ...real.staticDrawing!.legend, ...legend },
    rows: grid.map(formatBoardRow),
  };
  const recipe = staticRecipe(drawing, { fog: real.recipe.fog });
  redrawn.drawing = drawing;
  vi.spyOn(MapRegistry, 'get').mockImplementation((key) =>
    key === 'silesia'
      ? {
          ...real,
          staticDrawing: drawing,
          recipe,
          create: ({ boardId }) => runBoardPipeline(recipe, { boardId, mapId: key, seed: '' }),
        }
      : realGet(key),
  );
}

afterEach(() => {
  redrawn.drawing = null;
  vi.restoreAllMocks();
});

describe('REQ-TF-045 a new drawing meets saved changes', () => {
  function harvested(): SavedBoard {
    const world = silesia();
    remove(world, TREE);
    change(world, ROCK, 'resource', { amount: 1 });
    return storedBoardOf(world);
  }

  it('REQ-TF-045 an unrelated edit keeps the removal and the changed state', () => {
    const saved = harvested();
    redraw({ [FREE]: 'R' });

    const world = opened(saved);

    expect(tokenAt(world, TREE)).toBeNull();
    expect(tokenAt(world, ROCK)).toMatchObject({ resource: { amount: 1 } });
    expect(kindsOn(world, FREE)).toEqual(['rock']);
    expect(storedBoardOf(world).drawnChanges).toEqual(saved.drawnChanges);
  });

  it('REQ-TF-045 the removal of a tree does not take the rock drawn there later', () => {
    const saved = harvested();
    const warnings: string[] = [];
    redraw({ [TREE]: 'R', [ROCK]: 'A' });

    const world = opened(saved, { warnings });

    expect(kindsOn(world, TREE)).toEqual(['rock']);
    expect(tokenAt(world, ROCK)).toEqual(
      HexObjectFactory.create(idAt(ROCK), 'tree', { regrowMs: 25000 }),
    );
    expect(warnings).toHaveLength(2);
    expect(storedBoardOf(world).drawnChanges).toEqual([]);
  });

  it('REQ-TF-045 a new drawn value reaches a token whose other field changed', () => {
    const world = silesia();
    change(world, TREE, 'resource', { amount: 2 });
    const saved = storedBoardOf(world);
    redraw({}, { A: { hexobjectKey: 'tree', overrides: { regrowMs: 7 } } });

    expect(tokenAt(opened(saved), TREE)).toMatchObject({ resource: { amount: 2, regrowMs: 7 } });
  });

  it('REQ-TF-045 a tree drawn in place of a portal is another definition', () => {
    const saved = harvested();
    redraw({ [TREE]: 'C', [PORTAL]: '.' });

    expect(kindsOn(opened(saved, { choice: 'REPLACEMENT' }), TREE)).toEqual(['tree']);
  });

  it('REQ-TF-045 a move to a cell that is no longer drawn returns the token with a warning', () => {
    const world = silesia();
    croupierOf(world.map).moveToken(world.map, idAt(TREE), parseCoordinateKey(FREE));
    change(world, TREE, 'resource', { amount: 2 });
    const saved = storedBoardOf(world);
    const warnings: string[] = [];
    redraw({ [FREE]: '~' });

    const again = opened(saved, { warnings });

    expect(kindsOn(again, TREE)).toEqual(['tree']);
    expect(tokenAt(again, TREE)).toMatchObject({ resource: { amount: 2 } });
    expect(warnings).toHaveLength(1);
  });

  it.each([
    { name: 'another kind', record: removal(TREE, 'rock') },
    { name: 'a cell without a drawn token', record: removal(FREE, 'tree') },
  ])('REQ-TF-045 with the same drawing a change of $name is a damaged save', ({ record }) => {
    expect(() => opened(savedWith(record))).toThrow(SaveDocumentInvalidError);
  });

  it('REQ-TF-049 a redraw does not excuse a damaged record', () => {
    const saved = savedWith({ ...removal(TREE, 'tree'), id: `camp-map:${TREE}` });
    redraw({ [FREE]: 'R' });

    expect(() => opened(saved)).toThrow(SaveDocumentInvalidError);
  });
});

describe('REQ-TF-046 the hero is placed on the effective layout', () => {
  it.each([TREE, ROCK])('REQ-TF-046 the hero stays on the freed cell %s', (cell) => {
    const world = silesia();
    remove(world, cell);
    teleportHero(world, parseCoordinateKey(cell));

    const again = reload(world);

    expect(heroCellOf(again)).toEqual(parseCoordinateKey(cell));
    expect(kindsOn(again, cell)).toEqual(['hero']);
  });

  it.each([TREE, ROCK])('REQ-TF-046 the return cell %s of an absent hero stays', (cell) => {
    const world = silesia();
    remove(world, cell);
    takeHeroAway(world);
    world.returnHex = parseCoordinateKey(cell);
    const saved = storedBoardOf(world);

    expect(opened(saved).returnHex).toEqual(parseCoordinateKey(cell));
    redraw({ [FREE]: 'R' });
    expect(opened(saved).returnHex).toEqual(parseCoordinateKey(cell));
  });

  it('REQ-TF-046 another token drawn on the freed cell moves the hero to the nearest cell', () => {
    const world = silesia();
    remove(world, TREE);
    teleportHero(world, parseCoordinateKey(TREE));
    const saved = storedBoardOf(world);
    redraw({ [TREE]: 'R' });

    const again = opened(saved);

    expect(kindsOn(again, TREE)).toEqual(['rock']);
    expect(hexDistance(heroCellOf(again)!, parseCoordinateKey(TREE))).toBe(1);
  });

  it('REQ-TF-046 a moved token blocks its new cell for a saved hero', () => {
    const saved = storedBoardOf(silesia());
    const moved = { change: 'CHANGED', id: idAt(TREE), hexobjectKey: 'tree', at: FAR_FREE };

    const world = opened({ ...saved, drawnChanges: [moved as DrawnTokenChange] });

    expect(kindsOn(world, FAR_FREE)).toEqual(['tree']);
    expect(hexDistance(heroCellOf(world)!, parseCoordinateKey(FAR_FREE))).toBe(1);
  });
});
