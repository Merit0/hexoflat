import { afterEach, describe, expect, it } from 'vitest';
import { effectScope, ref, shallowRef, type EffectScope } from 'vue';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { createToolRing, type RingBoard } from './tool-ring';

const HERO = { columnIndex: 2, rowIndex: 2 };
const AROUND = getHexNeighbors(HERO);
const GRID = Array.from({ length: 25 }, (_, index) => ({
  coordinates: { columnIndex: index % 5, rowIndex: Math.floor(index / 5) },
}));
const TOOLS = ['lamp', 'rope', 'horn'].map((kind) => ({ id: `actor:${kind}`, kind }));

let scope: EffectScope | null = null;

afterEach(() => {
  scope?.stop();
  scope = null;
});

function boardWith(fields: Partial<RingBoard> = {}): RingBoard {
  return { boardId: 'board', hero: HERO, cells: GRID, tools: TOOLS, ...fields };
}

function setup(initial: RingBoard | null = boardWith()) {
  const board = shallowRef(initial);
  const inputAllowed = ref(true);
  scope = effectScope();
  const ring = scope.run(() => createToolRing({ board, inputAllowed }))!;
  return { board, inputAllowed, ring };
}

describe('REQ-TOOL-31 taking and turning a tool', () => {
  it.each([1, 2, 3])('goes around a list of %i tokens on one cell', (count) => {
    const tools = TOOLS.slice(0, count);
    const { ring } = setup(boardWith({ tools }));
    const expected = [...tools, tools[0]].map(({ id }) => id);

    const shown = expected.map(() => {
      ring.takeNext(AROUND[3]);
      expect(ring.shown.value?.cell).toEqual(AROUND[3]);
      return ring.shown.value?.toolId;
    });

    expect(shown).toEqual(expected);
  });

  it('turns to a neighbour cell and stays on any other cell', () => {
    const { ring } = setup();
    ring.takeNext(AROUND[0]);

    ring.aim(AROUND[2]);
    expect(ring.shown.value?.cell).toEqual(AROUND[2]);
    ring.aim({ columnIndex: 0, rowIndex: 0 });
    ring.aim(HERO);

    expect(ring.shown.value?.cell).toEqual(AROUND[2]);
  });

  it('takes, turns and replaces nothing while the input is not allowed', () => {
    const { ring, inputAllowed } = setup();
    ring.takeNext(AROUND[0]);
    inputAllowed.value = false;

    ring.takeNext(AROUND[1]);
    ring.aim(AROUND[1]);
    ring.place(TOOLS[1].id);

    expect(ring.shown.value).toEqual({ toolId: TOOLS[0].id, kind: 'lamp', cell: AROUND[0] });
  });

  it('places the named tool on the first cell, or on the cell of the tool it replaces', () => {
    const { ring } = setup();
    ring.place(TOOLS[1].id);
    expect(ring.shown.value).toMatchObject({ toolId: TOOLS[1].id, cell: AROUND[0] });

    ring.aim(AROUND[4]);
    ring.place(TOOLS[0].id);

    expect(ring.shown.value).toMatchObject({ toolId: TOOLS[0].id, cell: AROUND[4] });
  });

  it('puts the tool back and takes the first one again', () => {
    const { ring } = setup();
    ring.place(TOOLS[1].id);

    ring.putBack();
    expect(ring.shown.value).toBeNull();
    ring.takeNext(AROUND[1]);

    expect(ring.shown.value).toMatchObject({ toolId: TOOLS[0].id, cell: AROUND[1] });
  });
});

describe('REQ-TOOL-35 the ring empties when its centre changes', () => {
  it.each([
    ['another board', { boardId: 'next' }],
    ['a hero on another cell', { hero: AROUND[1] }],
  ])('puts the tool back at once on %s and keeps it back on return', (_name, change) => {
    const { board, ring } = setup();
    ring.takeNext(AROUND[0]);

    board.value = boardWith(change);
    expect(ring.shown.value).toBeNull();
    board.value = boardWith();

    expect(ring.shown.value).toBeNull();
  });

  it('keeps the tool when the same board and cell come in a new snapshot', () => {
    const { board, ring } = setup();
    ring.takeNext(AROUND[0]);

    board.value = boardWith({ hero: { ...HERO }, cells: [...GRID] });

    expect(ring.shown.value).toMatchObject({ toolId: TOOLS[0].id, cell: AROUND[0] });
  });
});

it('REQ-TOOL-60 a tool that left the list does not come back to the ring with its id', () => {
  const { board, ring } = setup();
  ring.takeNext(AROUND[0]);

  board.value = boardWith({ tools: TOOLS.slice(1) });
  expect(ring.shown.value).toBeNull();
  board.value = boardWith();

  expect(ring.shown.value).toBeNull();
});

it('REQ-TOOL-36 an empty list of tools takes nothing', () => {
  const { ring } = setup(boardWith({ tools: [] }));

  ring.takeNext(AROUND[0]);
  ring.place('actor:lamp');

  expect(ring.shown.value).toBeNull();
});

it.each([
  ['edge', { columnIndex: 2, rowIndex: 0 }],
  ['corner', { columnIndex: 0, rowIndex: 0 }],
])('REQ-TOOL-37 the tool never leaves the board at its %s', (_name, hero) => {
  const { ring } = setup(boardWith({ hero }));
  const onBoard = new Set(GRID.map(({ coordinates }) => coordinateKey(coordinates)));
  const outside = getHexNeighbors(hero).filter((cell) => !onBoard.has(coordinateKey(cell)));
  expect(outside).not.toHaveLength(0);

  for (const cell of outside) ring.takeNext(cell);
  expect(ring.shown.value).toBeNull();
  ring.place(TOOLS[0].id);
  for (const cell of outside) ring.aim(cell);

  expect(ring.places.value).toHaveLength(6 - outside.length);
  expect(onBoard).toContain(coordinateKey(ring.shown.value!.cell));
});
