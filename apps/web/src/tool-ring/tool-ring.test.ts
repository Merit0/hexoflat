import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick, ref, shallowRef, type EffectScope } from 'vue';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { createToolRing, type RingBoard, type ToolCommand } from './tool-ring';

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
  return { boardId: 'board', hero: HERO, cells: GRID, tools: TOOLS, tokens: [], ...fields };
}

function setup(initial: RingBoard | null = boardWith()) {
  const board = shallowRef(initial);
  const inputAllowed = ref(true);
  const sent: ToolCommand[] = [];
  const answers: ((isAccepted: boolean) => void)[] = [];
  const send = vi.fn(async (command: ToolCommand) => {
    const { boardId } = board.value!;
    sent.push(command);
    const isAccepted = await new Promise<boolean>((resolve) => answers.push(resolve));
    if (!isAccepted || board.value?.boardId !== boardId) return;
    const tokens =
      command.type === 'TOOL_PLACE'
        ? [{ id: command.payload.toolId, coordinates: command.payload.cell }]
        : [];
    board.value = { ...board.value, tokens };
  });
  scope = effectScope();
  const ring = scope.run(() => createToolRing({ board, inputAllowed, send }))!;
  const answer = async (isAccepted = true) => {
    await vi.waitFor(() => expect(answers).not.toHaveLength(0));
    answers.shift()!(isAccepted);
    await new Promise((resolve) => setTimeout(resolve));
  };
  return { board, inputAllowed, ring, sent, answers, answer };
}

const placed = (toolId: string, cell: IHexCoordinates): ToolCommand => ({
  type: 'TOOL_PLACE',
  payload: { toolId, cell },
});

describe('REQ-TOOL-31 taking and turning a tool', () => {
  it.each([1, 2, 3])('goes around a list of %i tokens on one cell', async (count) => {
    const tools = TOOLS.slice(0, count);
    const { ring, sent, answer } = setup(boardWith({ tools }));
    const expected = [...tools, tools[0]].map(({ id }) => id);

    const shown: (string | undefined)[] = [];
    for (let tick = 0; tick <= count; tick += 1) {
      ring.takeNext(AROUND[3]);
      shown.push(ring.shown.value?.toolId);
      expect(ring.shown.value?.cell).toEqual(AROUND[3]);
      if (sent.length < tick + 1 && (count > 1 || tick === 0)) await answer();
    }

    expect(shown).toEqual(expected);
  });

  it('turns to a neighbour cell and stays on any other cell', async () => {
    const { ring, answer } = setup();
    ring.takeNext(AROUND[0]);
    await answer();

    ring.aim(AROUND[2]);
    expect(ring.shown.value?.cell).toEqual(AROUND[2]);
    ring.aim({ columnIndex: 0, rowIndex: 0 });
    ring.aim(HERO);

    expect(ring.shown.value?.cell).toEqual(AROUND[2]);
  });

  it('takes, turns and replaces nothing while the input is not allowed', async () => {
    const { ring, inputAllowed, answer, sent } = setup();
    ring.takeNext(AROUND[0]);
    await answer();
    inputAllowed.value = false;

    ring.takeNext(AROUND[1]);
    ring.aim(AROUND[1]);
    ring.place(TOOLS[1].id);

    expect(ring.shown.value).toMatchObject({ toolId: TOOLS[0].id, cell: AROUND[0] });
    expect(sent).toHaveLength(1);
  });

  it('places the named tool on the first cell, or on the cell of the tool it replaces', async () => {
    const { ring, sent, answer } = setup();
    ring.place(TOOLS[1].id);
    await answer();
    ring.aim(AROUND[4]);
    await answer();
    ring.place(TOOLS[0].id);
    await answer();

    expect(sent).toEqual([
      placed(TOOLS[1].id, AROUND[0]),
      placed(TOOLS[1].id, AROUND[4]),
      placed(TOOLS[0].id, AROUND[4]),
    ]);
  });
});

describe('REQ-TOOL-32 one request at a time', () => {
  it('ends on the last cell of fast moves', async () => {
    const { ring, sent, answers, answer } = setup();
    ring.takeNext(AROUND[0]);
    await vi.waitFor(() => expect(answers).toHaveLength(1));

    for (const cell of AROUND.slice(1)) ring.aim(cell);
    expect(ring.shown.value?.cell).toEqual(AROUND[5]);
    expect(sent).toHaveLength(1);
    await answer();
    expect(sent).toHaveLength(2);
    await answer();

    expect(sent).toEqual([placed(TOOLS[0].id, AROUND[0]), placed(TOOLS[0].id, AROUND[5])]);
    expect(ring.shown.value?.cell).toEqual(AROUND[5]);
    expect(ring.settled()).toBeNull();
  });

  it('sends nothing for the cell where the tool already is', async () => {
    const { ring, sent, answer } = setup();
    ring.takeNext(AROUND[0]);
    await answer();

    ring.aim(AROUND[0]);
    ring.place(TOOLS[0].id);
    await nextTick();

    expect(sent).toHaveLength(1);
  });

  it('returns to the snapshot cell after a refusal', async () => {
    const { ring, answer, sent } = setup();
    ring.takeNext(AROUND[0]);
    await answer();
    ring.aim(AROUND[1]);

    await answer(false);

    expect(ring.shown.value?.cell).toEqual(AROUND[0]);
    expect(sent).toHaveLength(2);
  });

  it('puts the tool back even when the move before it is refused', async () => {
    const { ring, answer, sent } = setup();
    ring.takeNext(AROUND[0]);
    await answer();
    ring.aim(AROUND[1]);
    await nextTick();
    ring.putBack();
    expect(ring.shown.value).toBeNull();

    await answer(false);
    await answer();

    expect(sent.at(-1)).toEqual({ type: 'TOOL_RETURN', payload: {} });
    expect(ring.shown.value).toBeNull();
  });
});

describe('REQ-TOOL-35 reload and board change', () => {
  const left = [{ id: TOOLS[0].id, coordinates: AROUND[0] }];

  it('returns a tool found on the first snapshot and never shows it', async () => {
    const { board, ring, sent, answer } = setup(null);

    board.value = boardWith({ tokens: left });
    await nextTick();

    expect(ring.shown.value).toBeNull();
    await answer();
    expect(sent).toEqual([{ type: 'TOOL_RETURN', payload: {} }]);
    expect(ring.shown.value).toBeNull();
  });

  it('forgets the tool of the old board and its late answer', async () => {
    const { board, ring, sent, answers, answer } = setup();
    ring.takeNext(AROUND[0]);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    ring.aim(AROUND[1]);

    board.value = boardWith({ boardId: 'next' });
    expect(ring.shown.value).toBeNull();
    await answer();

    expect(ring.shown.value).toBeNull();
    expect(board.value.tokens).toEqual([]);
    expect(sent).toHaveLength(1);
  });
});

it('REQ-TOOL-36 an empty list of tools takes nothing', async () => {
  const { ring, sent } = setup(boardWith({ tools: [] }));

  ring.takeNext(AROUND[0]);
  ring.place('actor:lamp');
  await nextTick();

  expect(ring.shown.value).toBeNull();
  expect(ring.settled()).toBeNull();
  expect(sent).toEqual([]);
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
