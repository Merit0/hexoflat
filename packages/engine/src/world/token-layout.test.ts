import { describe, expect, it, vi } from 'vitest';
import { runOf } from '../chests/chest-test-setup';
import { STATIC_DRAWINGS } from '../content/boards';
import { contentKey } from '../content/content-keys';
import { HexObjectFactory } from '../factory/hex-object-factory';
import type { THexobjectKey } from '../registry/hexobjects-registry';
import type { LocationKey } from '../registry/location-key';
import type * as EnabledTokenKinds from './enabled-token-kinds';
import { tokenTypeLetsActorStand } from './actor-stand';
import { projectWorldForClient, projectWorldSnapshot } from './client-projection';
import {
  layoutOfDrawing,
  stacksToSave,
  withTokensLaidOut,
  type DrawnTokenChoice,
} from './token-layout';
import { exploreCells, hideCells } from './exploration-test-setup';
import { GameBoards } from './game-boards';
import { productionGame, testGameOfKinds } from './game-boards-test-setup';
import type { IHexCoordinates } from '../map/interfaces/hex-tile-config-interface';
import { coordinateKey } from '../utils/hex-utils';
import { heroCellOf } from './hero-presence';
import { createServerWorld, teleportHero } from './hero-presence-test-setup';
import { NO_GEAR } from './hero-sight-test-setup';
import type { ServerWorld } from './server-world';
import { tokensOnBoard } from './token-commands';
import { walkWorld } from './world-walk';
import { PLAIN_WALK } from './world-walk-test-setup';

vi.mock('./enabled-token-kinds', () => {
  const drawn = ['homeland-gate', 'camping-entrance', 'cave-entrance'];
  const items = ['wooden-log', 'stone', 'diamond'];
  return {
    DRAWN_TOKEN_KINDS: new Set(drawn),
    ENABLED_TOKEN_KINDS: new Set(['hero', 'tree', 'boulder', ...items, ...drawn]),
  };
});

const HERO = 'hero-1';
interface DrawnEntrance {
  readonly board: LocationKey;
  readonly kind: THexobjectKey;
  readonly at: IHexCoordinates;
  readonly beside: IHexCoordinates;
}

const CAVES: readonly DrawnEntrance[] = [
  {
    board: 'silesia',
    kind: 'cave-entrance',
    at: { columnIndex: 10, rowIndex: 3 },
    beside: { columnIndex: 11, rowIndex: 3 },
  },
  {
    board: 'silesia-north',
    kind: 'cave-entrance',
    at: { columnIndex: 13, rowIndex: 11 },
    beside: { columnIndex: 13, rowIndex: 10 },
  },
  {
    board: 'silesia-south',
    kind: 'cave-entrance',
    at: { columnIndex: 11, rowIndex: 3 },
    beside: { columnIndex: 12, rowIndex: 4 },
  },
];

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
    beside: { columnIndex: 9, rowIndex: 6 },
  },
] as const;

function boardBeside(
  { board, beside }: DrawnEntrance,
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

function drawnOn(world: ServerWorld, { at }: Pick<DrawnEntrance, 'at'>) {
  return portalsOn(world).filter((token) => coordinateKey(token.at) === coordinateKey(at));
}

describe('REQ-GATE-038 the croupier lays the tokens that the drawing names', () => {
  it.each(PORTALS)('REQ-GATE-038 $kind stands on its drawn cell of $board', (portal) => {
    const world = boardBeside(portal);

    expect(drawnOn(world, portal)).toEqual([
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
    expect(game.tokens.size).toBe(first.length + 1);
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
      legend: {
        A: { hexobjectKey: 'cave-entrance', overrides: { delveProfileId: 'silesia-cave-north' } },
      },
    };

    expect(layoutOfDrawing(drawing, 'wood', 'DRAWN')).toMatchObject([
      {
        at: { columnIndex: 1, rowIndex: 0 },
        token: {
          id: 'wood:1:0',
          hexobjectKey: 'cave-entrance',
          construction: { delveProfileId: 'silesia-cave-north' },
        },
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

    expect(tokens.map(({ id }) => id)).toContain(HERO);
    expect(tokens.map(({ id }) => id)).not.toContain('silesia-map:9:5');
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

    expect(drawnOn(world, portal)).toEqual([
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
    const drawing = { rows: ['A'], legend: { A: { hexobjectKey: 'boulder' } } };

    expect(layoutOfDrawing(drawing, 'wood', 'REPLACEMENT')).toMatchObject([
      { token: { hexobjectKey: 'boulder' } },
    ]);
  });
});

describe('REQ-GATE-044 a drawn token of another kind stays off the board', () => {
  it.each([
    { kind: 'tree', at: { columnIndex: 5, rowIndex: 5 }, choice: 'DRAWN' },
    { kind: 'tree', at: { columnIndex: 5, rowIndex: 5 }, choice: 'REPLACEMENT' },
    { kind: 'boulder', at: { columnIndex: 10, rowIndex: 2 }, choice: 'DRAWN' },
    { kind: 'boulder', at: { columnIndex: 10, rowIndex: 2 }, choice: 'REPLACEMENT' },
  ] as const)('REQ-GATE-044 with $choice the $kind that silesia draws does not lie', (row) => {
    const [, silesia] = PORTALS;

    const world = boardBeside(silesia, productionGame(), row.choice);

    expect(drawnOn(world, row)).toEqual([]);
  });
});

describe('REQ-GATE-046 the replacement of a portal', async () => {
  const { ENABLED_TOKEN_KINDS, PORTAL_KINDS } =
    await vi.importActual<typeof EnabledTokenKinds>('./enabled-token-kinds');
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
    const drawnKinds = new Set(PORTAL_ENTRIES.map(({ hexobjectKey }) => hexobjectKey));

    expect([...drawnKinds].sort()).toEqual([...PORTAL_KINDS].sort());
  });

  it.each(PORTAL_ENTRIES)(
    'REQ-GATE-046 $hexobjectKey of $board names an impassable token',
    ({ replacement }) => {
      const token = HexObjectFactory.create('replacement', contentKey(replacement!));

      expect(tokenTypeLetsActorStand(token)).toBe(false);
    },
  );
});

describe('REQ-CAVE-001 the cave entrance stands on its drawn cell', () => {
  const CASES = CAVES.flatMap((cave) => [
    { ...cave, choice: 'DRAWN' as const, stands: 'cave-entrance' },
    { ...cave, choice: 'REPLACEMENT' as const, stands: 'boulder' },
  ]);

  it.each(CASES)('REQ-CAVE-001 with $choice a $stands stands on $board', (row) => {
    const { board, at, choice, stands } = row;

    const world = boardBeside(row, productionGame(), choice);

    const id = `${board}-map:${at.columnIndex}:${at.rowIndex}`;
    expect(drawnOn(world, row)).toEqual([{ id, kind: stands, at }]);
  });

  it.each(CASES)('REQ-CAVE-001 the hero cannot step onto the $stands of $board', (row) => {
    const world = boardBeside(row, productionGame(), row.choice);
    exploreCells(world.map, row.at);

    const outcome = walkWorld(runOf(world), row.at, PLAIN_WALK);

    expect(outcome).toMatchObject({ ok: false, code: 'NO_ROUTE' });
    expect(heroCellOf(world)).toEqual(row.beside);
  });
});
