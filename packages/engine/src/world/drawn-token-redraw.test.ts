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
  BOARD,
  contentsOf,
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
  idsAt,
  removal,
  savedWith,
} from './drawn-token-test-setup';
import { croupierOf, GameBoards } from './game-boards';
import { productionGame } from './game-boards-test-setup';
import { heroCellOf } from './hero-presence';
import { takeHeroAway, teleportHero } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import { SaveDocumentInvalidError } from './save-document-error';
import { type SavedBoard } from './saved-board';
import { storedBoardOf } from './saved-board-test-setup';
import type { ServerWorld } from './server-world';
import { deserializeWorldDocument } from './static-board-document';
import { accessibleTokenOf, tokenCellOf } from './token-commands';
import { drawnTokenId } from './token-ids';
import { drawnChangesToSave, withTokensLaidOut, type AuthoredDrawing } from './token-layout';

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

const STACK_AT = parseCoordinateKey(TREE);
const slot = (index: number) => drawnTokenId(BOARD, STACK_AT, index);
const drawStack = (instances: number, edits: Record<string, string> = {}): void => {
  const legend: AuthoredDrawing['legend'] = { S: { hexobjectKey: 'rock', instances } };
  redraw({ [TREE]: 'S', ...edits }, legend);
};
const record = (index: number, state: object) =>
  ({ change: 'CHANGED', id: slot(index), hexobjectKey: 'rock', state }) as DrawnTokenChange;
const taken = (index: number) =>
  ({ change: 'REMOVED', id: slot(index), hexobjectKey: 'rock' }) as DrawnTokenChange;
const amount = (index: number) => record(index, { resource: { amount: index + 1 } });

const adopted = (saved: SavedBoard, warnings: string[] = []) => {
  const { map } = deserializeWorldDocument(saved, {
    sight: NO_GEAR,
    game: productionGame(),
    warn: (text) => warnings.push(text),
  });
  return drawnChangesToSave(map);
};

describe('REQ-TF-061 persistence of several instances of one cell through the croupier', () => {
  const covered = [0, 1, 2, 3, 4].map((index) => record(index, { concealed: true }));
  function coveredStack() {
    const saved = savedWith(...covered);
    drawStack(5);
    return opened(saved);
  }

  it('REQ-TF-061 REQ-TF-057 one instance is removed, one changes, three stay', () => {
    const world = coveredStack();
    remove(world, `${TREE}#2`);
    change(world, `${TREE}#3`, 'resource', { amount: 1 });

    const again = reload(world);

    expect(idsAt(again, TREE)).toEqual([slot(0), slot(1), slot(3), slot(4)]);
    expect(tokenAt(again, `${TREE}#3`)).toMatchObject({ resource: { amount: 1 } });
    expect(contentsOf(again)).toEqual(contentsOf(world));
    expect(storedBoardOf(again).drawnChanges).toEqual([
      covered[0],
      covered[1],
      taken(2),
      record(3, { concealed: true, resource: { amount: 1 } }),
      covered[4],
    ]);
  });

  it('REQ-TF-057 REQ-TF-062 a new order and a new cell change no id', () => {
    const world = coveredStack();
    const { map } = world;
    const croupier = croupierOf(map);
    croupier.moveToken(map, slot(0), parseCoordinateKey(FREE));
    croupier.moveToken(map, slot(0), STACK_AT);
    expect(idsAt(world, TREE)).toEqual([slot(1), slot(2), slot(3), slot(4), slot(0)]);
    croupier.moveToken(map, slot(1), parseCoordinateKey(FREE));

    const again = reload(world);

    expect(tokenCellOf(again.map, slot(1))?.coordinates).toEqual(parseCoordinateKey(FREE));
    expect(idsAt(again, TREE).sort()).toEqual([slot(0), slot(2), slot(3), slot(4)]);
    expect(contentsOf(again)).toEqual(contentsOf(world));
  });

  it('REQ-TF-057 a token added to the cell changes no id of the stack', () => {
    const world = coveredStack();
    const placed = croupierOf(world.map).placeNewToken(world.map, STACK_AT, (id) =>
      HexObjectFactory.create(id, 'rock'),
    );
    expect(placed).toMatchObject({ kind: 'PLACED', token: { id: 'play:t1' } });

    expect(idsAt(world, TREE)).toEqual([0, 1, 2, 3, 4].map(slot).concat('play:t1'));
  });
});

describe('REQ-TF-059 saved changes of a stack meet another quantity', () => {
  it.each([
    { from: 1, to: 5, kept: [0], lost: 0 },
    { from: 5, to: 7, kept: [0, 1, 2, 3, 4], lost: 0 },
    { from: 5, to: 3, kept: [0, 1, 2], lost: 2 },
    { from: 5, to: 1, kept: [0], lost: 4 },
  ])('REQ-TF-059 from $from to $to instances the shared slots keep changes', (row) => {
    const saved = savedWith(...Array.from({ length: row.from }, (_, index) => amount(index)));
    const warnings: string[] = [];
    drawStack(row.to);

    expect(adopted(saved, warnings)).toEqual(row.kept.map(amount));
    expect(warnings).toHaveLength(row.lost);
  });

  it('REQ-TF-059 REQ-TF-061 a stack elsewhere touches no saved change', () => {
    const saved = savedWith(amount(0), taken(1), amount(4));
    drawStack(5, { [FREE]: 'S' });

    expect(adopted(saved)).toEqual([amount(0), taken(1), amount(4)]);
  });

  it('REQ-TF-059 a slot that returns is new when a save was made without it', () => {
    const saved = savedWith(taken(0), taken(4));
    drawStack(3);
    const without = adopted(saved)!;
    drawStack(5);

    expect(without).toEqual([taken(0)]);
    expect(adopted({ ...saved, drawnChanges: without })).toEqual([taken(0)]);
    expect(adopted(saved)).toEqual([taken(0), taken(4)]);
  });

  it.each([
    { name: 'a slot written as #0', id: `${idAt(TREE)}#0` },
    { name: 'a slot after a colon', id: `${idAt(TREE)}:1` },
    { name: 'a slot of another board', id: `camp-map:${TREE}#1` },
  ])('REQ-TF-060 $name is a damaged save', ({ id }) => {
    const saved = savedWith({ ...taken(0), id });
    drawStack(5);

    expect(() => adopted(saved)).toThrow(SaveDocumentInvalidError);
  });

  it('REQ-TF-060 two changes of one slot are a damaged save', () => {
    const saved = savedWith(taken(1), amount(1));
    drawStack(5);

    expect(() => adopted(saved)).toThrow(SaveDocumentInvalidError);
  });

  it('REQ-TF-060 a slot that the same drawing does not name is a damaged save', () => {
    const saved = savedWith({ ...removal(TREE, 'tree'), id: slot(1) });

    expect(() => adopted(saved)).toThrow(SaveDocumentInvalidError);
  });

  it.each([TREE, `${TREE}#1`])(
    'REQ-TF-060 a saved stack with the drawn id %s is refused',
    (cell) => {
      const saved = storedBoardOf(silesia());
      const rock = HexObjectFactory.create(idAt(cell), 'rock');
      const stacks = [...saved.stacks, { at: parseCoordinateKey(FREE), tokens: [rock] }];

      expect(() => opened({ ...saved, stacks })).toThrow(SaveDocumentInvalidError);
    },
  );
});

describe('REQ-TF-077 REQ-TF-078 a visible authored stack is saved and loaded', () => {
  const topOf = (world: ServerWorld) => accessibleTokenOf(world.map, idsAt(world)[0])?.id;
  const slots = (...indexes: number[]) => indexes.map(slot);
  function visibleStack(instances = 5) {
    const saved = storedBoardOf(silesia());
    drawStack(instances);
    return opened(saved);
  }
  const placeRock = ({ map }: ServerWorld) =>
    croupierOf(map).placeNewToken(map, STACK_AT, (id) => HexObjectFactory.create(id, 'rock'));

  it.each([1, 5])('REQ-TF-068 REQ-TF-077 %i drawn rocks lie openly on one cell', (count) => {
    const world = visibleStack(count);

    expect(idsAt(world)).toEqual(slots(0, 1, 2, 3, 4).slice(0, count));
    expect(kindsOn(world, TREE)).toEqual(Array(count).fill('rock'));
    expect(topOf(world)).toBe(slot(count - 1));
    expect(contentsOf(reload(world))).toEqual(contentsOf(world));
  });

  it('REQ-TF-077 a partly used stack keeps its ids, its state, its order and its top', () => {
    const world = visibleStack();
    remove(world, `${TREE}#4`);
    remove(world, `${TREE}#1`);
    change(world, `${TREE}#2`, 'resource', { amount: 7 });

    const again = reload(reload(world));

    expect(idsAt(again)).toEqual(slots(0, 2, 3));
    expect(topOf(again)).toBe(slot(3));
    expect(contentsOf(again)).toEqual(contentsOf(world));
    expect(storedBoardOf(again).drawnChanges).toEqual([
      taken(1),
      record(2, { resource: { amount: 7 } }),
      taken(4),
    ]);
  });

  it('REQ-TF-069 REQ-TF-078 played rocks stay above the drawn ones after a load', () => {
    const world = visibleStack(3);
    expect([placeRock(world).kind, placeRock(world).kind]).toEqual(['PLACED', 'PLACED']);
    expect(placeRock(world)).toEqual({ kind: 'REFUSED', code: 'TOKEN_CELL_TAKEN' });
    const order = [...slots(0, 1, 2), 'play:t1', 'play:t2'];
    expect(idsAt(world)).toEqual(order);

    const again = reload(world);

    expect(idsAt(again)).toEqual(order);
    expect(topOf(again)).toBe('play:t2');
    expect(GameBoards.ofBoard(again.map).tokenEvents.peek()).toEqual([]);
    expect(idsAt(withTokensLaidOut(again, 'DRAWN'))).toEqual(order);
  });

  it('REQ-TF-069 a save with a sixth rock is damaged and is not cut to five', () => {
    const saved = storedBoardOf(silesia());
    drawStack(5);
    const extra = { at: STACK_AT, tokens: [HexObjectFactory.create('play:t1', 'rock')] };

    expect(() => opened({ ...saved, stacks: [...saved.stacks, extra] })).toThrow(
      SaveDocumentInvalidError,
    );
  });

  it('REQ-TF-078 TF-F23 a drawn rock that leaves and returns loads in the drawn order', () => {
    const world = visibleStack(3);
    const { map } = world;
    croupierOf(map).moveToken(map, slot(0), parseCoordinateKey(FREE));
    croupierOf(map).moveToken(map, slot(0), STACK_AT);
    expect(idsAt(world)).toEqual(slots(1, 2, 0));

    const again = reload(world);

    expect(idsAt(again)).toEqual(slots(0, 1, 2));
    expect(contentsOf(again)).toEqual(contentsOf(world));
  });
});
