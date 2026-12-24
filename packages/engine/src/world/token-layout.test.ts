import { describe, expect, it } from 'vitest';
import { runOf } from '../chests/chest-test-setup';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import { projectWorldForClient } from './client-projection';
import { tokenLayoutOf, stacksToSave, layoutOfDrawing } from './token-layout';
import { exploreCells, hideCells } from './exploration-test-setup';
import { GameBoards } from './game-boards';
import { productionGame, testGameOfKinds } from './game-boards-test-setup';
import { heroCellOf } from './hero-presence';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import type { ServerWorld } from './server-world';
import { tokensOnBoard } from './token-commands';
import { walkWorld } from './world-walk';
import { PLAIN_WALK } from './world-walk-test-setup';

const HERO = 'hero-1';
const DOORS = [
  {
    board: 'camping',
    kind: 'homeland-gate',
    at: { columnIndex: 7, rowIndex: 4 },
    beside: { columnIndex: 7, rowIndex: 5 },
  },
  {
    board: 'silesia',
    kind: 'camping-entrance',
    at: { columnIndex: 9, rowIndex: 5 },
    beside: { columnIndex: 8, rowIndex: 5 },
  },
] as const;

function layTokens(world: ServerWorld): void {
  const { croupier } = GameBoards.ofBoard(world.map);
  for (const { at, token } of tokenLayoutOf(world)) croupier.restoreToken(world.map, at, token);
}

function boardBeside(
  { board, beside }: (typeof DOORS)[number],
  game = productionGame(),
): ServerWorld {
  const world = createServerWorld(board, `${board}-map`, 'seed', HERO, NO_GEAR, game);
  teleportHero(world, beside);
  layTokens(world);
  return world;
}

function doorsOn({ map }: ServerWorld) {
  const { tokens } = GameBoards.ofBoard(map);
  return tokensOnBoard(map)
    .filter(({ id }) => id !== HERO)
    .map(({ id, hexobjectKey }) => ({ id, kind: hexobjectKey, at: tokens.placeOf(id)!.at }));
}

describe('REQ-GATE-038 the croupier lays the tokens that the drawing names', () => {
  it.each(DOORS)('REQ-GATE-038 $kind stands on its drawn cell of $board', (door) => {
    const world = boardBeside(door);

    expect(doorsOn(world)).toEqual([
      {
        id: `${door.board}-map:${door.at.columnIndex}:${door.at.rowIndex}`,
        kind: door.kind,
        at: door.at,
      },
    ]);
  });

  it.each(DOORS)('REQ-GATE-038 $board opened twice in a game holds one $kind', (door) => {
    const game = productionGame();
    const first = doorsOn(boardBeside(door, game));

    const again = doorsOn(boardBeside(door, game));

    expect(again).toEqual(first);
    expect(game.tokens.size).toBe(2);
  });

  it.each(DOORS)('REQ-GATE-038 laying $kind twice places nothing and tells no event', (door) => {
    const world = boardBeside(door);
    const { tokenEvents } = GameBoards.ofBoard(world.map);
    const before = doorsOn(world);
    tokenEvents.drain();

    layTokens(world);

    expect(doorsOn(world)).toEqual(before);
    expect(tokenEvents.drain()).toEqual([]);
  });

  it.each(DOORS)('REQ-GATE-038 the stacks to save of $board hold only the hero', (door) => {
    const world = boardBeside(door);

    expect(stacksToSave(world)).toMatchObject([{ at: door.beside, tokens: [{ id: HERO }] }]);
  });

  it('REQ-GATE-038 any drawn kind gets the id of its cell and its overrides', () => {
    const drawing = {
      rows: ['. A'],
      legend: { A: { hexobjectKey: 'tree', overrides: { regrowMs: 7 } } },
    };

    expect(layoutOfDrawing(drawing, 'wood')).toMatchObject([
      {
        at: { columnIndex: 1, rowIndex: 0 },
        token: { id: 'wood:1:0', hexobjectKey: 'tree', resource: { regrowMs: 7 } },
      },
    ]);
  });

  it('REQ-GATE-038 a hero in a drawing is never a drawn token', () => {
    const drawing = { rows: ['H'], legend: { H: { hexobjectKey: 'hero' } } };

    expect(layoutOfDrawing(drawing, 'wood')).toEqual([]);
  });
});

it.each(DOORS)('REQ-GATE-034 $board holds no $kind when its kind is off', (door) => {
  const heroOnly: THexobjectKey = 'hero';

  const world = boardBeside(door, testGameOfKinds(heroOnly));

  expect(doorsOn(world)).toEqual([]);
});

it.each(DOORS)('REQ-GATE-004 a step onto $kind is refused and costs no Will', (door) => {
  const world = boardBeside(door);
  exploreCells(world.map, door.at);
  const run = runOf(world);
  const progress = structuredClone(run.progress);

  const outcome = walkWorld(run, door.at, PLAIN_WALK);

  expect(outcome).toMatchObject({ ok: false, code: 'NO_ROUTE', events: [] });
  expect(run.progress).toEqual(progress);
  expect(heroCellOf(world)).toEqual(door.beside);
});

describe('REQ-GATE-032 the client learns of a door only by sight', () => {
  const [, silesia] = DOORS;

  it('REQ-GATE-032 a door under fog is not in the projection', () => {
    const world = boardBeside(silesia);
    hideCells(world.map, silesia.at);

    const { tokens } = projectWorldForClient(world, 'PLAYER');

    expect(tokens.map(({ kind }) => kind)).toEqual(['hero']);
  });

  it.each(DOORS)('REQ-GATE-032 a visible $kind shows no target board', (door) => {
    const world = boardBeside(door);
    exploreCells(world.map, door.at);

    const { tokens } = projectWorldForClient(world, 'PLAYER');

    expect(tokens).toContainEqual({
      id: `${door.board}-map:${door.at.columnIndex}:${door.at.rowIndex}`,
      kind: door.kind,
      coordinates: door.at,
    });
  });
});
