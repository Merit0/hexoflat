import { describe, expect, it } from 'vitest';
import { runOf } from '../chests/chest-test-setup';
import { STATIC_DRAWINGS } from '../content/boards';
import { contentKey } from '../content/content-keys';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import { tokenTypeLetsActorStand } from './actor-stand';
import { projectWorldForClient, projectWorldSnapshot } from './client-projection';
import { ENABLED_TOKEN_KINDS, PORTAL_KINDS } from './enabled-token-kinds';
import {
  layoutOfDrawing,
  stacksToSave,
  withTokensLaidOut,
  type DrawnTokenChoice,
} from './token-layout';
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
const PORTALS = [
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

function boardBeside(
  { board, beside }: (typeof PORTALS)[number],
  game = productionGame(),
  choice: DrawnTokenChoice = 'DRAWN',
): ServerWorld {
  const world = createServerWorld(board, `${board}-map`, 'seed', HERO, NO_GEAR, game);
  teleportHero(world, beside);
  return withTokensLaidOut(world, choice);
}

function portalsOn({ map }: ServerWorld) {
  const { tokens } = GameBoards.ofBoard(map);
  return tokensOnBoard(map)
    .filter(({ id }) => id !== HERO)
    .map(({ id, hexobjectKey }) => ({ id, kind: hexobjectKey, at: tokens.placeOf(id)!.at }));
}

describe('REQ-GATE-038 the croupier lays the tokens that the drawing names', () => {
  it.each(PORTALS)('REQ-GATE-038 $kind stands on its drawn cell of $board', (portal) => {
    const world = boardBeside(portal);

    expect(portalsOn(world)).toEqual([
      {
        id: `${portal.board}-map:${portal.at.columnIndex}:${portal.at.rowIndex}`,
        kind: portal.kind,
        at: portal.at,
      },
    ]);
  });

  it.each(PORTALS)('REQ-GATE-038 $board opened twice in a game holds one $kind', (portal) => {
    const game = productionGame();
    const first = portalsOn(boardBeside(portal, game));

    const again = portalsOn(boardBeside(portal, game));

    expect(again).toEqual(first);
    expect(game.tokens.size).toBe(2);
  });

  it.each(PORTALS)(
    'REQ-GATE-038 laying $kind twice places nothing and tells no event',
    (portal) => {
      const world = boardBeside(portal);
      const { tokenEvents } = GameBoards.ofBoard(world.map);
      const before = portalsOn(world);
      tokenEvents.drain();

      withTokensLaidOut(world, 'DRAWN');

      expect(portalsOn(world)).toEqual(before);
      expect(tokenEvents.drain()).toEqual([]);
    },
  );

  it.each(PORTALS)('REQ-GATE-038 the stacks to save of $board hold only the hero', (portal) => {
    const world = boardBeside(portal);

    expect(stacksToSave(world)).toMatchObject([{ at: portal.beside, tokens: [{ id: HERO }] }]);
  });

  it('REQ-GATE-038 any drawn kind gets the id of its cell and its overrides', () => {
    const drawing = {
      rows: ['. A'],
      legend: { A: { hexobjectKey: 'tree', overrides: { regrowMs: 7 } } },
    };

    expect(layoutOfDrawing(drawing, 'wood', 'DRAWN')).toMatchObject([
      {
        at: { columnIndex: 1, rowIndex: 0 },
        token: { id: 'wood:1:0', hexobjectKey: 'tree', resource: { regrowMs: 7 } },
      },
    ]);
  });

  it('REQ-GATE-038 a hero in a drawing is never a drawn token', () => {
    const drawing = { rows: ['H'], legend: { H: { hexobjectKey: 'hero' } } };

    expect(layoutOfDrawing(drawing, 'wood', 'DRAWN')).toEqual([]);
  });
});

it.each(PORTALS)('REQ-GATE-034 $board holds no $kind when its kind is off', (portal) => {
  const heroOnly: THexobjectKey = 'hero';

  const world = boardBeside(portal, testGameOfKinds(heroOnly));

  expect(portalsOn(world)).toEqual([]);
});

it.each(PORTALS)('REQ-GATE-004 a step onto $kind is refused and costs no Will', (portal) => {
  const world = boardBeside(portal);
  exploreCells(world.map, portal.at);
  const run = runOf(world);
  const progress = structuredClone(run.progress);

  const outcome = walkWorld(run, portal.at, PLAIN_WALK);

  expect(outcome).toMatchObject({ ok: false, code: 'NO_ROUTE', events: [] });
  expect(run.progress).toEqual(progress);
  expect(heroCellOf(world)).toEqual(portal.beside);
});

describe('REQ-GATE-032 the client learns of a portal only by sight', () => {
  const [, silesia] = PORTALS;

  it('REQ-GATE-032 a portal under fog is not in the projection', () => {
    const world = boardBeside(silesia);
    hideCells(world.map, silesia.at);

    const { tokens } = projectWorldForClient(world, 'PLAYER');

    expect(tokens.map(({ kind }) => kind)).toEqual(['hero']);
  });

  it.each(PORTALS)('REQ-GATE-032 a visible $kind shows no target board', (portal) => {
    const world = boardBeside(portal);
    exploreCells(world.map, portal.at);

    const { tokens } = projectWorldForClient(world, 'PLAYER');

    expect(tokens).toContainEqual({
      id: `${portal.board}-map:${portal.at.columnIndex}:${portal.at.rowIndex}`,
      kind: portal.kind,
      coordinates: portal.at,
    });
  });
});

describe('REQ-GATE-043 the replacement stands in the place of the portal', () => {
  const replaced = (portal: (typeof PORTALS)[number]) =>
    boardBeside(portal, productionGame(), 'REPLACEMENT');

  it.each(PORTALS)('REQ-GATE-043 a tree with the same id stands for $kind', (portal) => {
    const world = replaced(portal);

    expect(portalsOn(world)).toEqual([
      {
        id: `${portal.board}-map:${portal.at.columnIndex}:${portal.at.rowIndex}`,
        kind: 'tree',
        at: portal.at,
      },
    ]);
  });

  it.each(PORTALS)('REQ-GATE-043 a step onto the tree of $board is refused for free', (portal) => {
    const world = replaced(portal);
    exploreCells(world.map, portal.at);
    const run = runOf(world);
    const progress = structuredClone(run.progress);

    const outcome = walkWorld(run, portal.at, PLAIN_WALK);

    expect(outcome).toMatchObject({ ok: false, code: 'NO_ROUTE', events: [] });
    expect(run.progress).toEqual(progress);
    expect(heroCellOf(world)).toEqual(portal.beside);
  });

  it.each(PORTALS)('REQ-GATE-043 the tree of $board offers nothing to a hand', (portal) => {
    const world = replaced(portal);
    exploreCells(world.map, portal.at);

    const { tokens } = projectWorldSnapshot(world, 'PLAYER', []);

    expect(tokens.find(({ kind }) => kind === 'tree')?.options).toEqual([]);
  });

  it.each(PORTALS)('REQ-GATE-043 the stacks to save of $board hold no tree', (portal) => {
    const world = replaced(portal);

    expect(stacksToSave(world)).toMatchObject([{ at: portal.beside, tokens: [{ id: HERO }] }]);
  });

  it('REQ-GATE-043 an entry without a replacement keeps its drawn token', () => {
    const drawing = { rows: ['A'], legend: { A: { hexobjectKey: 'rock' } } };

    expect(layoutOfDrawing(drawing, 'wood', 'REPLACEMENT')).toMatchObject([
      { token: { hexobjectKey: 'rock' } },
    ]);
  });
});

describe('REQ-GATE-044 no other drawn token lies on a board', () => {
  const BOARDS: readonly { board: LocationKey; places: string[] }[] = [
    { board: 'camping', places: ['camping-map:7:4'] },
    { board: 'silesia', places: ['silesia-map:9:5'] },
    { board: 'silesia-north', places: [] },
    { board: 'silesia-west', places: [] },
    { board: 'silesia-east', places: [] },
    { board: 'silesia-south', places: [] },
  ];
  const CASES = BOARDS.flatMap((row) => [
    { ...row, choice: 'DRAWN' as const },
    { ...row, choice: 'REPLACEMENT' as const },
  ]);

  it.each(CASES)('REQ-GATE-044 $board with $choice holds only $places', (row) => {
    const { board, places, choice } = row;
    const world = createServerWorld(board, `${board}-map`, 'seed', HERO, NO_GEAR, productionGame());

    withTokensLaidOut(world, choice);

    expect(portalsOn(world).map(({ id }) => id)).toEqual(places);
  });
});

describe('REQ-GATE-046 the replacement of a portal', () => {
  const PORTAL_ENTRIES = STATIC_DRAWINGS.flatMap(({ id, legend }) =>
    Object.values(legend)
      .filter(({ hexobjectKey }) => PORTAL_KINDS.includes(contentKey(hexobjectKey)))
      .map((entry) => ({ board: id, ...entry })),
  );

  const REPLACEMENTS = STATIC_DRAWINGS.flatMap(({ id, legend }) =>
    Object.values(legend).flatMap(({ replacement }) =>
      replacement ? [{ board: id, replacement }] : [],
    ),
  );

  it.each(REPLACEMENTS)(
    'REQ-GATE-046 the replacement $replacement of $board may lie on a board',
    ({ replacement }) => {
      expect(ENABLED_TOKEN_KINDS.has(contentKey(replacement))).toBe(true);
    },
  );

  it('REQ-GATE-046 the static boards draw every portal kind', () => {
    expect(PORTAL_ENTRIES.map(({ hexobjectKey }) => hexobjectKey).sort()).toEqual(
      [...PORTAL_KINDS].sort(),
    );
  });

  it.each(PORTAL_ENTRIES)(
    'REQ-GATE-046 $hexobjectKey of $board names an impassable token',
    ({ replacement }) => {
      const token = HexObjectFactory.create('replacement', contentKey(replacement!));

      expect(tokenTypeLetsActorStand(token)).toBe(false);
    },
  );
});
