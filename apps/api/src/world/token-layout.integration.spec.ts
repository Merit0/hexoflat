import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { catalogueBoardSource, openBoard } from '@hexoflat/engine';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import { hexDistance } from '@hexoflat/engine/utils/hex-utils';
import { ENABLED_TOKEN_KINDS } from '@hexoflat/engine/world/enabled-token-kinds';
import { productionGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { commandJournal } from '../db/schema';
import { ensureExpedition, readServerDocument } from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { onHeldMap, placeHeroIn, readStoredWorld, storeHeroOn } from './world-test-support';
import { withTokensLaidOut } from './world-documents';
import { WorldService } from './world.service';

vi.mock('@hexoflat/engine/world/enabled-token-kinds', async (importOriginal) => {
  const original = await importOriginal<{ ENABLED_TOKEN_KINDS: ReadonlySet<string> }>();
  return { ENABLED_TOKEN_KINDS: new Set(original.ENABLED_TOKEN_KINDS) };
});

type Hex = { columnIndex: number; rowIndex: number };
const CAMP_DOOR: Hex = { columnIndex: 7, rowIndex: 4 };
const DOORS = [
  {
    board: 'camping',
    kind: 'homeland-gate',
    at: CAMP_DOOR,
    beside: { columnIndex: 7, rowIndex: 5 },
  },
  {
    board: 'silesia',
    kind: 'camping-entrance',
    at: { columnIndex: 9, rowIndex: 5 },
    beside: { columnIndex: 8, rowIndex: 5 },
  },
] as const;

const kinds = ENABLED_TOKEN_KINDS as Set<string>;
const enabled = [...kinds];

function switchDoorsOff(): void {
  for (const { kind } of DOORS) kinds.delete(kind);
}

describe('REQ-GATE-038 the start cell of a board', () => {
  it('REQ-GATE-038 a start cell under a drawn door moves to a cell beside it', () => {
    const board = openBoard(catalogueBoardSource('camping', 'camp-map', 'seed'), {
      heroId: 'hero-1',
      sight: NO_GEAR,
      game: productionGame(),
    });

    const { returnHex } = withTokensLaidOut({ ...board, returnHex: CAMP_DOOR });

    expect(hexDistance(returnHex!, CAMP_DOOR)).toBe(1);
  });
});

describe.skipIf(!inject('dbAvailable'))('drawn doors on the server (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterEach(() => {
    for (const kind of enabled) kinds.add(kind);
  });
  afterAll(async () => {
    await kit.close();
  });

  async function heroBeside({ board, beside }: (typeof DOORS)[number]) {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, board);
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const { boardId } = await served(userId, heroId);
    const held = await readStoredWorld(kit.db, expeditionId, boardId);
    await storeHeroOn(kit.db, { heroId, expeditionId }, held, beside);
    return { userId, heroId, expeditionId, boardId };
  }

  async function served(userId: string, heroId: string) {
    return (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;
  }

  async function doorsServed(userId: string, heroId: string) {
    return (await served(userId, heroId)).tokens.filter(({ kind }) => kind !== 'hero');
  }

  async function progressOf(userId: string, heroId: string) {
    return (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
  }

  async function walkTo(userId: string, heroId: string, target: Hex) {
    const { revision, state } = await progressOf(userId, heroId);
    return world.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: revision,
      command: {
        type: 'WORLD_MOVE_TO',
        payload: { heroId, ...onHeldMap('WORLD_MOVE_TO', { target }, state) },
      },
    });
  }

  it.each(DOORS)('REQ-GATE-038 $board serves one $kind with one id on every load', async (door) => {
    const { userId, heroId, boardId } = await heroBeside(door);
    const first = await doorsServed(userId, heroId);

    const again = await doorsServed(userId, heroId);

    expect(first).toEqual([
      {
        id: `${boardId}:${door.at.columnIndex}:${door.at.rowIndex}`,
        kind: door.kind,
        coordinates: door.at,
      },
    ]);
    expect(again).toEqual(first);
  });

  it.each(DOORS)('REQ-GATE-038 the documents of $board name no $kind', async (door) => {
    const { expeditionId, boardId } = await heroBeside(door);

    const placement = await readServerDocument(kit.db, expeditionId, 'srv-placement');
    const board = await readServerDocument(kit.db, expeditionId, `srv-world:${boardId}`);

    expect(placement).toContain('"hero"');
    expect(placement).not.toContain(door.kind);
    expect(board).not.toContain(door.kind);
  });

  it('REQ-GATE-038 a load with doors writes no journal entry and no revision', async () => {
    const { userId, heroId } = await heroBeside(DOORS[0]);
    const { revision } = await progressOf(userId, heroId);

    await world.ensure(userId, heroId, 'camping');

    const journal = await kit.db
      .select()
      .from(commandJournal)
      .where(eq(commandJournal.heroId, heroId));
    expect(journal).toEqual([]);
    expect((await progressOf(userId, heroId)).revision).toBe(revision);
  });

  it.each(DOORS)('REQ-GATE-004 the server refuses a step onto $kind for free', async (door) => {
    const { userId, heroId } = await heroBeside(door);
    const before = (await progressOf(userId, heroId)).state as ProgressState;

    const refused = await walkTo(userId, heroId, door.at);

    expect(refused).toMatchObject({ result: 'rejected', code: 'NO_ROUTE' });
    expect((await progressOf(userId, heroId)).state).toEqual(before);
  });

  it.each(DOORS)('REQ-GATE-034 a save of $board with doors opens without them', async (door) => {
    const { userId, heroId } = await heroBeside(door);
    expect(await doorsServed(userId, heroId)).toHaveLength(1);
    await world.ensure(userId, heroId, door.board);

    switchDoorsOff();

    expect(await doorsServed(userId, heroId)).toEqual([]);
    expect(await walkTo(userId, heroId, door.at)).toMatchObject({
      result: 'applied',
      hero: { coordinates: door.at },
    });
  });
});
