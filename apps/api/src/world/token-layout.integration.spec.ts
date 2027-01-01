import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { catalogueBoardSource, openBoard } from '@hexoflat/engine';
import type { PortalSwitch, ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import { coordinateKey, getHexNeighbors, hexDistance } from '@hexoflat/engine/utils/hex-utils';
import { ENABLED_TOKEN_KINDS } from '@hexoflat/engine/world/enabled-token-kinds';
import {
  productionGame,
  putTestToken,
  testGame,
} from '@hexoflat/engine/world/game-boards-test-setup';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { emptyInventoryState, mintItem } from '@hexoflat/engine/inventory/inventory-state';
import { hideCells } from '@hexoflat/engine/world/exploration-test-setup';
import type { ServerWorld } from '@hexoflat/engine';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import { tokenCellOf, tokensOnBoard } from '@hexoflat/engine/world/token-commands';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import { commandJournal, expeditionBlobs } from '../db/schema';
import { loadAggregates, loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import {
  blockAround,
  findStoredWorld,
  journalOf,
  onHeldMap,
  placeHeroIn,
  readStoredWorld,
  servedHeroCell,
  storedGameplay,
  storeHeroOn,
} from './world-test-support';
import * as worldDocuments from './world-documents';
import { withTokensLaidOut } from '@hexoflat/engine/world/token-layout';
import { WorldService } from './world.service';

vi.mock('@hexoflat/engine/world/enabled-token-kinds', () => {
  const drawn = ['homeland-gate', 'camping-entrance', 'cave-entrance'];
  return {
    DRAWN_TOKEN_KINDS: new Set(drawn),
    ENABLED_TOKEN_KINDS: new Set([
      'hero',
      'tree',
      'boulder',
      'wooden-log',
      'stone',
      'diamond',
      'cave-exit',
      'hero-portal-endpoint',
      ...drawn,
    ]),
  };
});

type Hex = { columnIndex: number; rowIndex: number };
type PortalEnd = NonNullable<ProgressState['heroPortal']>['origin'];
const CAMPING_HASH_BEFORE_REPLACEMENT =
  '9dea754ac0cd128e748653d0c9753cf60e53564122e4cde8c10c8bf2797c9548';
const CAMP_PORTAL: Hex = { columnIndex: 7, rowIndex: 4 };
const PORTALS = [
  {
    board: 'camping',
    kind: 'homeland-gate',
    at: CAMP_PORTAL,
    beside: { columnIndex: 7, rowIndex: 5 },
  },
  {
    board: 'silesia',
    kind: 'camping-entrance',
    at: { columnIndex: 9, rowIndex: 5 },
    beside: { columnIndex: 9, rowIndex: 6 },
  },
] as const;

const CAVES = [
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
] as const;
type Entrance = (typeof PORTALS)[number] | (typeof CAVES)[number];

const kinds = ENABLED_TOKEN_KINDS as Set<string>;
const enabled = [...kinds];

function switchPortalsOff(): void {
  for (const { kind } of PORTALS) kinds.delete(kind);
}

describe('REQ-GATE-038 the start cell of a board', () => {
  it('REQ-GATE-038 a start cell under a drawn portal moves to a cell beside it', () => {
    const board = openBoard(catalogueBoardSource('camping', 'camp-map', 'seed'), {
      heroId: 'hero-1',
      sight: NO_GEAR,
      game: productionGame(),
    });

    const { returnHex } = withTokensLaidOut({ ...board, returnHex: CAMP_PORTAL }, 'DRAWN');

    expect(hexDistance(returnHex!, CAMP_PORTAL)).toBe(1);
  });
});

describe.skipIf(!inject('dbAvailable'))('drawn portals on the server (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    for (const kind of enabled) kinds.add(kind);
  });
  afterAll(async () => {
    await kit.close();
  });

  async function heroBeside({ board, beside }: Pick<Entrance, 'board' | 'beside'>) {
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

  const tokensAt = (tokens: ClientWorldSnapshot['tokens'], { at }: Pick<Entrance, 'at'>) =>
    tokens.filter(({ coordinates }) => coordinateKey(coordinates) === coordinateKey(at));

  async function servedAt(
    { userId, heroId }: { userId: string; heroId: string },
    entrance: Pick<Entrance, 'at'>,
  ) {
    return tokensAt((await served(userId, heroId)).tokens, entrance);
  }

  async function progressOf(userId: string, heroId: string) {
    return (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
  }

  async function send(
    { userId, heroId }: { userId: string; heroId: string },
    type: string,
    payload: Record<string, unknown>,
  ) {
    const { revision, state } = await progressOf(userId, heroId);
    return world.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, state) } },
    });
  }

  const walkTo = (userId: string, heroId: string, target: Hex) =>
    send({ userId, heroId }, 'WORLD_MOVE_TO', { target });

  it.each(PORTALS)(
    'REQ-GATE-038 $board serves one $kind with one id on every load',
    async (portal) => {
      const { userId, heroId, boardId } = await heroBeside(portal);
      const first = await servedAt({ userId, heroId }, portal);

      const again = await servedAt({ userId, heroId }, portal);

      expect(first).toEqual([
        {
          id: `${boardId}:${portal.at.columnIndex}:${portal.at.rowIndex}`,
          kind: portal.kind,
          coordinates: portal.at,
          options: ['weapon', 'shield'].map((slot) => ({
            toolId: `${heroId}:hand:${slot}`,
            action: 'ENTER',
          })),
        },
      ]);
      expect(again).toEqual(first);
    },
  );

  it.each(PORTALS)('REQ-GATE-038 the documents of $board name no $kind', async (portal) => {
    const { expeditionId, boardId } = await heroBeside(portal);

    const placement = await readServerDocument(kit.db, expeditionId, 'srv-placement');
    const board = await readServerDocument(kit.db, expeditionId, `srv-world:${boardId}`);

    expect(placement).toContain('"hero"');
    expect(placement).not.toContain(portal.kind);
    expect(board).not.toContain(portal.kind);
  });

  it('REQ-GATE-038 a load with portals writes no journal entry and no revision', async () => {
    const { userId, heroId } = await heroBeside(PORTALS[0]);
    const { revision } = await progressOf(userId, heroId);

    await world.ensure(userId, heroId, 'camping');

    const journal = await kit.db
      .select()
      .from(commandJournal)
      .where(eq(commandJournal.heroId, heroId));
    expect(journal).toEqual([]);
    expect((await progressOf(userId, heroId)).revision).toBe(revision);
  });

  it.each(PORTALS)('REQ-GATE-004 the server refuses a step onto $kind for free', async (portal) => {
    const { userId, heroId } = await heroBeside(portal);
    const before = (await progressOf(userId, heroId)).state as ProgressState;

    const refused = await walkTo(userId, heroId, portal.at);

    expect(refused).toMatchObject({ result: 'rejected', code: 'NO_ROUTE' });
    expect((await progressOf(userId, heroId)).state).toEqual(before);
  });

  it.each(PORTALS)(
    'REQ-GATE-034 a save of $board with portals opens without them',
    async (portal) => {
      const { userId, heroId } = await heroBeside(portal);
      expect(await servedAt({ userId, heroId }, portal)).toHaveLength(1);
      await world.ensure(userId, heroId, portal.board);

      switchPortalsOff();

      expect(await servedAt({ userId, heroId }, portal)).toEqual([]);
      expect(await walkTo(userId, heroId, portal.at)).toMatchObject({
        result: 'applied',
        hero: { coordinates: portal.at },
      });
    },
  );

  type Player = Awaited<ReturnType<typeof heroBeside>>;
  type Portal = (typeof PORTALS)[number];
  const [CAMP, SILESIA] = PORTALS;

  const optionOn = ({ heroId, boardId }: Player, { at }: Entrance) => ({
    toolId: `${heroId}:hand:weapon`,
    targetId: `${boardId}:${at.columnIndex}:${at.rowIndex}`,
    action: 'ENTER',
  });

  const interactEnvelope = (
    heroId: string,
    payload: Record<string, unknown>,
    expectedRevision: number,
    commandId: string = randomUUID(),
  ) => ({
    commandId,
    heroId,
    aggregate: 'progress',
    expectedRevision,
    command: { type: 'WORLD_INTERACT', payload },
  });

  async function enter(
    { userId, heroId }: Player,
    option: ReturnType<typeof optionOn>,
    commandId: string = randomUUID(),
    expectedRevision?: number,
  ) {
    const { revision, state } = await progressOf(userId, heroId);
    const payload = { heroId, ...onHeldMap('WORLD_INTERACT', option, state) };
    return world.execute(
      userId,
      interactEnvelope(heroId, payload, expectedRevision ?? revision, commandId),
    );
  }

  async function equip({ heroId }: Player, ...slots: ('weapon' | 'shield')[]) {
    const state = emptyInventoryState(heroId);
    for (const slot of slots) state.equip[slot] = mintItem(state, 'axe', 1);
    await kit.db.transaction(async (tx) => {
      const { inventory } = await loadAggregatesForUpdate(tx, heroId, ['inventory']);
      await saveAggregate(tx, heroId, 'inventory', inventory!.revision, state);
    });
    return state;
  }

  function firstPlaceOf({ toolUses }: ClientWorldSnapshot) {
    return toolUses?.flatMap((use) => ('places' in use ? use.places : [])).at(0);
  }

  async function readyToOpenPortal() {
    const player = await heroBeside(CAMP);
    const { userId, heroId } = player;
    await enter(player, optionOn(player, CAMP));
    vi.stubEnv('HEXOFLAT_E2E_FIXTURES', '1');
    const grant = await kit.service.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'inventory',
      expectedRevision: 0,
      command: {
        type: 'DEV_GRANT_ITEM',
        payload: { heroId, revision: 0, key: 'hero-portal', amount: 10 },
      },
    });
    expect(grant.result).toBe('applied');
    const equipped = await kit.service.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'inventory',
      expectedRevision: 1,
      command: {
        type: 'MOVE_ITEM',
        payload: {
          heroId,
          revision: 1,
          from: { container: 'bag', index: 0 },
          to: { container: 'equip', slot: 'weapon' },
          split: false,
        },
      },
    });
    expect(equipped.result).toBe('applied');
    const progress = await progressOf(userId, heroId);
    const toggled = await kit.service.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: progress.revision,
      command: { type: 'SWITCH_TELEPORT', payload: { heroId, teleport: true } },
    });
    expect(toggled.result).toBe('applied');
    const before = await served(userId, heroId);
    const at = firstPlaceOf(before);
    const open = () => send(player, 'WORLD_INTERACT', { action: 'USE', toolId: heroId + ':0', at });
    return { player, open };
  }

  async function openedPortal() {
    const { player, open: openPair } = await readyToOpenPortal();
    const { userId, heroId } = player;
    const open = await openPair();
    expect(open).toMatchObject({
      result: 'applied',
      aggregates: { inventory: { state: { equip: { weapon: { amount: 9 } } } } },
    });
    const origin = (await served(userId, heroId)).tokens.find(
      (t) => t.kind === 'hero-portal-endpoint',
    )!;
    return { player, origin, hand: heroId + ':hand:shield' };
  }

  it('REQ-RETURN-028 a failed second board write rolls back the entire opening', async () => {
    const { player, open } = await readyToOpenPortal();
    const before = await storedState(player);
    const save = worldDocuments.saveWorldDocument;
    const failure = vi
      .spyOn(worldDocuments, 'saveWorldDocument')
      .mockImplementation(async (tx, id, board) => {
        if (board.map.id === player.boardId) throw new Error('CAMP_WRITE_FAILED');
        await save(tx, id, board);
      });
    await expect(open()).rejects.toThrow('CAMP_WRITE_FAILED');
    expect(failure).toHaveBeenCalledTimes(2);
    failure.mockRestore();
    expect(await storedState(player)).toEqual(before);
    expect((await open()).result).toBe('applied');
  });

  it('REQ-RETURN-029 expiry persists cleanup after the camp token is lost', async () => {
    const { player, origin } = await openedPortal();
    const { userId, heroId, expeditionId, boardId } = player;
    const camp = await readStoredWorld(kit.db, expeditionId, boardId);
    const endpoint = tokensOnBoard(camp.map).find(
      ({ hexobjectKey }) => hexobjectKey === 'hero-portal-endpoint',
    )!;
    const at = tokenCellOf(camp.map, endpoint.id)!;
    putTestToken(camp.map, at, null);
    await kit.db.transaction((tx) => worldDocuments.saveWorldDocument(tx, expeditionId, camp));
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 300_000);
    const expired = await send(player, 'WORLD_EXPIRE_PORTAL', { originId: origin.id });
    expect(expired.result).toBe('applied');
    const active = expired.touched?.find(({ locationKey }) => locationKey === 'silesia')?.world;
    expect(active).toBeDefined();
    expect(active!.portalExpiry).toBeUndefined();
    expect(active!.tokens.some(({ id }) => id === origin.id)).toBe(false);
    const restored = await served(userId, heroId);
    expect(restored.portalExpiry).toBeUndefined();
    expect(restored.tokens.some(({ id }) => id === origin.id)).toBe(false);
    expect(firstPlaceOf(restored)).toBeDefined();
    expect((await progressOf(userId, heroId)).state).toMatchObject({ knowledge: { current: 40 } });
  });

  it('REQ-RETURN-025 a pair left past its deadline stays shut until the first command closes it', async () => {
    const { player, origin, hand } = await openedPortal();
    const { userId, heroId } = player;
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 3_600_000);
    expect((await served(userId, heroId)).portalExpiry).toEqual({
      originId: origin.id,
      remainingMs: 0,
    });
    const entry = { action: 'ENTER', targetId: origin.id, toolId: hand };
    expect(await send(player, 'WORLD_INTERACT', entry)).toMatchObject({ code: 'PORTAL_EXPIRED' });
    const closed = await send(player, 'WORLD_EXPIRE_PORTAL', { originId: origin.id });
    expect(closed.result).toBe('applied');
    expect((await served(userId, heroId)).portalExpiry).toBeUndefined();
  });

  it('REQ-RETURN-030 a lost cave closes the pair that was opened inside it', async () => {
    const { player } = await readyToOpenPortal();
    const { userId, heroId, expeditionId, boardId } = player;
    const surface = await readStoredWorld(
      kit.db,
      expeditionId,
      (await served(userId, heroId)).boardId,
    );
    await storeHeroOn(kit.db, { heroId, expeditionId }, surface, CAVES[0].beside);
    const [entrance] = await servedAt(player, CAVES[0]);
    const entry = { action: 'ENTER', targetId: entrance.id, toolId: heroId + ':hand:shield' };
    expect((await send(player, 'WORLD_INTERACT', entry)).result).toBe('applied');
    const cave = await served(userId, heroId);
    const use = { action: 'USE', toolId: heroId + ':0', at: firstPlaceOf(cave) };
    expect((await send(player, 'WORLD_INTERACT', use)).result).toBe('applied');
    const isPairOnCamp = async () =>
      tokensOnBoard((await readStoredWorld(kit.db, expeditionId, boardId)).map).some(
        ({ hexobjectKey }) => hexobjectKey === 'hero-portal-endpoint',
      );
    const isPairHeld = async () =>
      (await loadAggregates(kit.db, heroId, ['progress'])).progress!.state.heroPortal !== undefined;
    expect([await isPairOnCamp(), await isPairHeld()]).toEqual([true, true]);

    await kit.db.transaction((tx) =>
      worldDocuments.deleteWorldDocuments(tx, expeditionId, [cave.boardId]),
    );
    await world.recoverLostBoard(userId, heroId);

    expect((await served(userId, heroId)).locationKey).toBe('camping');
    expect([await isPairOnCamp(), await isPairHeld()]).toEqual([false, false]);
  });

  it('REQ-RETURN-023 expires the pair in storage on the server clock', async () => {
    const { player, origin } = await openedPortal();
    const { heroId, userId, expeditionId } = player;
    const board = await served(userId, heroId);
    expect(board.portalExpiry?.originId).toBe(origin.id);
    expect(board.portalExpiry?.remainingMs).toBeGreaterThan(0);
    const early = await send(player, 'WORLD_EXPIRE_PORTAL', { originId: origin.id });
    expect(early).toMatchObject({ result: 'rejected', code: 'PORTAL_ACTIVE' });
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 300_000);
    const expired = await send(player, 'WORLD_EXPIRE_PORTAL', { originId: origin.id });
    expect(expired.result).toBe('applied');
    expect(expired.touched).toHaveLength(2);
    expect((await served(userId, heroId)).portalExpiry).toBeUndefined();
    const camp = await readStoredWorld(kit.db, expeditionId, player.boardId);
    expect(tokensOnBoard(camp.map).some((t) => t.hexobjectKey === 'hero-portal-endpoint')).toBe(
      false,
    );
  });

  it('REQ-RETURN-021 persists the removal of both ends when entering a cave', async () => {
    const { player, hand } = await openedPortal();
    const { userId, heroId, expeditionId } = player;
    const origin = await readStoredWorld(
      kit.db,
      expeditionId,
      (await served(userId, heroId)).boardId,
    );
    await storeHeroOn(kit.db, { heroId, expeditionId }, origin, CAVES[0].beside);
    const [entrance] = await servedAt(player, CAVES[0]);
    const trip = await send(player, 'WORLD_INTERACT', {
      action: 'ENTER',
      targetId: entrance.id,
      toolId: hand,
    });
    expect(trip.result).toBe('applied');
    const camp = await readStoredWorld(kit.db, expeditionId, player.boardId);
    expect(tokensOnBoard(camp.map).some((t) => t.hexobjectKey === 'hero-portal-endpoint')).toBe(
      false,
    );
    const campSnapshot = trip.touched?.find((other) => other.locationKey === 'camping')?.world;
    expect(campSnapshot).toBeDefined();
    expect(campSnapshot!.tokens).not.toContainEqual(
      expect.objectContaining({ kind: 'hero-portal-endpoint' }),
    );
  });

  it('REQ-RETURN-007 persists both portals and closes the pair after a round trip', async () => {
    const { player, origin, hand } = await openedPortal();
    const { userId, heroId } = player;
    const entered = await send(player, 'WORLD_INTERACT', {
      action: 'ENTER',
      targetId: origin.id,
      toolId: hand,
    });
    expect(entered.travel?.locationKey).toBe('camping');
    const camp = await served(userId, heroId);
    const endpoint = camp.tokens.find((t) => t.kind === 'hero-portal-endpoint')!;
    expect(endpoint.options).toEqual([{ toolId: hand, action: 'ENTER' }]);
    const returned = await send(player, 'WORLD_INTERACT', {
      action: 'ENTER',
      targetId: endpoint.id,
      toolId: hand,
    });
    expect(returned.travel?.locationKey).toBe('silesia');
    expect(
      (await served(userId, heroId)).tokens.some((t) => t.kind === 'hero-portal-endpoint'),
    ).toBe(false);
    expect((await progressOf(userId, heroId)).state).toMatchObject({ knowledge: { current: 40 } });
  });

  describe('REQ-PM-021 REQ-PM-023 REQ-PM-026 the hero portal without a free arrival cell', () => {
    async function pairOf(player: Player) {
      const { progress } = await loadAggregates(kit.db, player.heroId, ['progress']);
      return progress!.state.heroPortal!;
    }

    async function expectBlockedCrossing(
      player: Player,
      hand: string,
      from: PortalEnd,
      to: PortalEnd,
    ) {
      const { userId, heroId, expeditionId } = player;
      const { map } = await readStoredWorld(kit.db, expeditionId, to.mapId);
      await blockAround(kit.db, expeditionId, to.mapId, tokenCellOf(map, to.tokenId)!.coordinates);
      const pair = await pairOf(player);
      const before = await storedGameplay(kit.db, player);
      const { tokens, boardId } = await served(userId, heroId);

      const refused = await send(player, 'WORLD_INTERACT', {
        action: 'ENTER',
        targetId: from.tokenId,
        toolId: hand,
      });

      expect(refused).toMatchObject({
        result: 'rejected',
        code: 'NO_ARRIVAL',
        events: [],
        hero: { mapId: from.mapId },
      });
      expect(await storedGameplay(kit.db, player)).toEqual(before);
      expect(await pairOf(player)).toEqual(pair);
      for (const { mapId, tokenId } of [from, to]) {
        const held = await readStoredWorld(kit.db, expeditionId, mapId);
        expect(tokenCellOf(held.map, tokenId)).not.toBeNull();
      }
      const reloaded = (await new WorldService(kit.db, kit.heroes).snapshot(
        userId,
        heroId,
      )) as ClientWorldSnapshot;
      expect(reloaded).toMatchObject({ boardId, tokens });
      expect((await journalOf(kit.db, player)).at(-1)).toMatchObject({
        result: 'rejected',
        reason: 'NO_ARRIVAL',
        newRevision: null,
      });
    }

    it('REQ-PM-021 REQ-PM-023 REQ-PM-026 the way to the camp is refused and keeps the pair', async () => {
      const { player, hand } = await openedPortal();
      const { origin, camp } = await pairOf(player);

      await expectBlockedCrossing(player, hand, origin, camp);
    });

    it('REQ-PM-021 REQ-PM-023 REQ-PM-026 the way back is refused and keeps the pair', async () => {
      const { player, hand } = await openedPortal();
      const { origin, camp } = await pairOf(player);
      const entry = { action: 'ENTER', targetId: origin.tokenId, toolId: hand };
      expect(await send(player, 'WORLD_INTERACT', entry)).toMatchObject({ result: 'applied' });

      await expectBlockedCrossing(player, hand, camp, origin);
    });
  });

  async function storedState({ userId, heroId, expeditionId }: Player) {
    const blobs = await kit.db
      .select({ key: expeditionBlobs.key, data: expeditionBlobs.data })
      .from(expeditionBlobs)
      .where(eq(expeditionBlobs.expeditionId, expeditionId));
    const { aggregates } = await kit.service.snapshot(userId, heroId);
    return { blobs: blobs.sort((a, b) => a.key.localeCompare(b.key)), aggregates };
  }

  function whenLoaded(mapId: string, change: (loaded: ServerWorld) => void) {
    const load = worldDocuments.loadWorldDocument;
    vi.spyOn(worldDocuments, 'loadWorldDocument').mockImplementation(async (tx, input) => {
      const loaded = await load(tx, input);
      if (loaded?.map.id === mapId) change(loaded);
      return loaded;
    });
  }

  const removePortal =
    ({ at }: Portal) =>
    ({ map }: ServerWorld): void =>
      putTestToken(map, map.tileAt(at)!, null);

  const wallPortalIn =
    ({ at: portalAt }: Portal) =>
    (board: ServerWorld): void => {
      testGame().load(board);
      for (const at of getHexNeighbors(portalAt)) {
        const cell = board.map.tileAt(at);
        if (!cell) continue;
        const id = `wall:${at.columnIndex}:${at.rowIndex}`;
        putTestToken(board.map, cell, HexObjectFactory.create(id, 'mountain'));
      }
    };

  async function boardIdOf({ userId, heroId }: Player, { board }: Portal) {
    return ((await world.ensure(userId, heroId, board)) as { boardId: string }).boardId;
  }

  async function besideSilesiaPortalWithCamp() {
    const player = await heroBeside(SILESIA);
    return { player, campId: await boardIdOf(player, CAMP) };
  }

  it('REQ-GATE-020 camping, silesia, camping keeps one hero token on one board', async () => {
    const player = await heroBeside(CAMP);
    const { userId, heroId, expeditionId, boardId: campId } = player;

    const there = await enter(player, optionOn(player, CAMP));
    const silesiaId = there.hero!.mapId;
    const back = await enter(player, optionOn({ ...player, boardId: silesiaId }, SILESIA));

    expect(there).toMatchObject({ result: 'applied', travel: { locationKey: 'silesia' } });
    expect(back).toMatchObject({
      result: 'applied',
      hero: { locationKey: 'camping', mapId: campId },
    });
    expect((await served(userId, heroId)).tokens.map(({ id }) => id)).toContain(heroId);
    const left = await findStoredWorld(kit.db, expeditionId, silesiaId);
    expect(left!.map.id).toBe(silesiaId);
    const placement = await readServerDocument(kit.db, expeditionId, 'srv-placement');
    expect(placement!.split(`"${heroId}"`)).toHaveLength(2);
  });

  it('REQ-GATE-015 REQ-GATE-027 a crossing serves the portal back with its options and open neighbours', async () => {
    const player = await heroBeside(CAMP);

    const { travel } = await enter(player, optionOn(player, CAMP));

    const { tokens, cells, boardId } = travel!.world;
    const hidden = cells.filter(({ kind }) => kind === 'hidden').map((cell) => cell.coordinates);
    const around = getHexNeighbors(servedHeroCell({ tokens })!);
    expect(tokens).toContainEqual({
      id: `${boardId}:9:5`,
      kind: 'camping-entrance',
      coordinates: SILESIA.at,
      options: ['weapon', 'shield'].map((slot) => ({
        toolId: `${player.heroId}:hand:${slot}`,
        action: 'ENTER',
      })),
    });
    expect(hidden.filter((at) => around.some((near) => hexDistance(near, at) === 0))).toEqual([]);
  });

  it('REQ-GATE-023 a repeated command does not cross twice', async () => {
    const player = await heroBeside(CAMP);
    const { revision } = await progressOf(player.userId, player.heroId);
    const commandId = randomUUID();
    const option = { ...optionOn(player, CAMP), expectedMapId: player.boardId };
    const first = await enter(player, option, commandId, revision);
    const before = await storedState(player);

    const replay = await enter(player, option, commandId, revision);

    expect(first.result).toBe('applied');
    expect(replay).toMatchObject({ result: 'applied', replayed: true, hero: first.hero });
    expect(await storedState(player)).toEqual(before);
  });

  it('REQ-GATE-024 after a reload the hero is on the new board', async () => {
    const player = await heroBeside(CAMP);
    const crossed = await enter(player, optionOn(player, CAMP));

    const reloaded = (await new WorldService(kit.db, kit.heroes).snapshot(
      player.userId,
      player.heroId,
    )) as ClientWorldSnapshot;

    expect(reloaded).toMatchObject(crossed.travel!.world);
    expect(servedHeroCell(reloaded)).toEqual(crossed.hero!.coordinates);
  });

  it('REQ-GATE-011 one free hand is enough', async () => {
    const player = await heroBeside(CAMP);
    await equip(player, 'weapon');
    const option = { ...optionOn(player, CAMP), toolId: `${player.heroId}:hand:shield` };

    expect((await enter(player, option)).result).toBe('applied');
  });

  it('REQ-GATE-011 REQ-GATE-012 with both hands covered the portal offers nothing and refuses', async () => {
    const player = await heroBeside(CAMP);
    await equip(player, 'weapon', 'shield');
    const [portal] = await servedAt(player, CAMP);

    const refused = await enter(player, optionOn(player, CAMP));

    expect(portal.options).toEqual([]);
    expect(refused).toMatchObject({ result: 'rejected', code: 'INVALID_ACTION' });
  });

  it('REQ-GATE-032 the served portal does not name the target board', async () => {
    const player = await heroBeside(CAMP);

    const [portal] = await servedAt(player, CAMP);

    expect(JSON.stringify(portal)).not.toContain(SILESIA.board);
  });

  it.each([
    { code: 'NO_PORTAL_BACK', spoil: removePortal(SILESIA) },
    { code: 'NO_ARRIVAL', spoil: wallPortalIn(SILESIA) },
  ])(
    'REQ-GATE-032 the whole $code answer tells nothing new of the target board',
    async (refusal) => {
      const player = await heroBeside(CAMP);
      const silesiaId = await boardIdOf(player, SILESIA);
      whenLoaded(silesiaId, refusal.spoil);
      const known = await kit.service.snapshot(player.userId, player.heroId);

      const { aggregates, ...answer } = await enter(player, optionOn(player, CAMP));

      expect(answer).toMatchObject({ result: 'rejected', code: refusal.code });
      expect(JSON.stringify(answer)).not.toContain(SILESIA.board);
      expect(JSON.stringify({ answer, aggregates })).not.toContain(silesiaId);
      expect(aggregates).toEqual(known.aggregates);
    },
  );

  it('REQ-GATE-023 two commands at the same time cross once', async () => {
    const player = await heroBeside(CAMP);
    const option = { ...optionOn(player, CAMP), expectedMapId: player.boardId };
    const { revision } = await progressOf(player.userId, player.heroId);

    const answers = await Promise.all([
      enter(player, option, randomUUID(), revision),
      enter(player, option, randomUUID(), revision),
    ]);

    const applied = answers.filter(({ result }) => result === 'applied');
    const refused = answers.filter(({ result }) => result !== 'applied');
    const placement = await readServerDocument(kit.db, player.expeditionId, 'srv-placement');
    expect(applied).toMatchObject([{ travel: { locationKey: 'silesia' } }]);
    expect(refused).toMatchObject([{ result: 'conflict', code: 'REVISION_CONFLICT' }]);
    expect((await served(player.userId, player.heroId)).locationKey).toBe('silesia');
    expect(placement!.split(`"${player.heroId}"`)).toHaveLength(2);
  });

  it('REQ-GATE-026 another user cannot send the hero through the portal', async () => {
    const player = await heroBeside(CAMP);
    const intruder = await kit.newPlayer();
    const { revision } = await progressOf(player.userId, player.heroId);
    const before = await storedState(player);
    const { heroId, boardId } = player;
    const payload = { heroId, expectedMapId: boardId, ...optionOn(player, CAMP) };

    const refused = world.execute(intruder.userId, interactEnvelope(heroId, payload, revision));

    await expect(refused).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(await storedState(player)).toEqual(before);
  });

  it('REQ-GATE-026 the id of another hero in the payload is FORBIDDEN', async () => {
    const player = await heroBeside(CAMP);
    const other = await kit.newPlayer();
    const { revision } = await progressOf(player.userId, player.heroId);
    const option = optionOn(player, CAMP);
    const payload = { heroId: other.heroId, expectedMapId: player.boardId, ...option };

    const refused = world.execute(
      player.userId,
      interactEnvelope(player.heroId, payload, revision),
    );

    await expect(refused).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  async function switchPortals(
    { userId, heroId }: Pick<Player, 'userId' | 'heroId'>,
    portals: PortalSwitch,
  ) {
    const { revision } = await progressOf(userId, heroId);
    return kit.service.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: revision,
      command: { type: 'SWITCH_PORTALS', payload: { heroId, portals } },
    });
  }

  it.each(PORTALS)('REQ-GATE-043 with OFF $board serves a tree for $kind', async (portal) => {
    const player = await heroBeside(portal);

    await switchPortals(player, 'OFF');

    expect(await servedAt(player, portal)).toEqual([
      {
        id: `${player.boardId}:${portal.at.columnIndex}:${portal.at.rowIndex}`,
        kind: 'tree',
        coordinates: portal.at,
        face: 'FRONT',
        options: [],
      },
    ]);
  });

  it('REQ-GATE-043 a board opened for the first time with OFF gets the tree', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, 'camping');
    await switchPortals({ userId, heroId }, 'OFF');

    const save = vi.spyOn(worldDocuments, 'saveWorldDocument');

    await world.ensure(userId, heroId, 'silesia');

    const opened = save.mock.calls.map(([, , board]) => board);
    const silesia = opened.find(({ locationKey }) => locationKey === 'silesia')!;
    expect(tokensOnBoard(silesia.map)).toContainEqual(
      expect.objectContaining({ id: `${silesia.map.id}:9:5`, hexobjectKey: 'tree' }),
    );
  });

  it.each(PORTALS)(
    'REQ-GATE-043 with OFF a step onto the tree of $board is free',
    async (portal) => {
      const player = await heroBeside(portal);
      await switchPortals(player, 'OFF');
      const before = (await progressOf(player.userId, player.heroId)).state;

      const refused = await walkTo(player.userId, player.heroId, portal.at);

      expect(refused).toMatchObject({ result: 'rejected', code: 'NO_ROUTE' });
      expect((await progressOf(player.userId, player.heroId)).state).toEqual(before);
    },
  );

  it('REQ-GATE-043 with OFF the hand cannot ENTER the tree', async () => {
    const player = await heroBeside(CAMP);
    await switchPortals(player, 'OFF');

    const refused = await enter(player, optionOn(player, CAMP));

    expect(refused).toMatchObject({ result: 'rejected', code: 'INVALID_ACTION' });
  });

  it('REQ-GATE-045 OFF stays after a reload', async () => {
    const player = await heroBeside(CAMP);
    await switchPortals(player, 'OFF');

    const reloaded = (await new WorldService(kit.db, kit.heroes).snapshot(
      player.userId,
      player.heroId,
    )) as ClientWorldSnapshot;

    expect(tokensAt(reloaded.tokens, CAMP).map(({ kind }) => kind)).toEqual(['tree']);
  });

  it('REQ-GATE-045 a save without the field opens with the portal', async () => {
    const player = await heroBeside(CAMP);

    const { state } = await progressOf(player.userId, player.heroId);

    expect(state).not.toHaveProperty('portals');
    expect(await servedAt(player, CAMP)).toMatchObject([{ kind: 'homeland-gate' }]);
  });

  it('REQ-GATE-045 ON, OFF, ON gives the same portal and ENTER works', async () => {
    const player = await heroBeside(CAMP);
    const first = await servedAt(player, CAMP);

    await switchPortals(player, 'OFF');
    await switchPortals(player, 'ON');

    expect(await servedAt(player, CAMP)).toEqual(first);
    expect(await enter(player, optionOn(player, CAMP))).toMatchObject({
      result: 'applied',
      travel: { locationKey: 'silesia' },
    });
  });

  it('REQ-GATE-047 a camping save of the older drawing keeps the hero and the revealed cells', async () => {
    const { userId, heroId, expeditionId, boardId } = await heroBeside(CAMP);
    const key = `srv-world:${boardId}`;
    const saved = JSON.parse((await readServerDocument(kit.db, expeditionId, key))!) as {
      drawingHash: string;
    };
    const older = JSON.stringify({ ...saved, drawingHash: CAMPING_HASH_BEFORE_REPLACEMENT });
    await kit.db.transaction((tx) => writeServerDocument(tx, expeditionId, key, older));
    const revealed = await readServerDocument(kit.db, expeditionId, 'srv-exploration');

    await world.ensure(userId, heroId, 'camping');

    expect(saved.drawingHash).not.toBe(CAMPING_HASH_BEFORE_REPLACEMENT);
    expect(servedHeroCell(await served(userId, heroId))).toEqual(CAMP.beside);
    expect(revealed).toContain(boardId);
    expect(await readServerDocument(kit.db, expeditionId, 'srv-exploration')).toEqual(revealed);
  });

  it.each(CAVES)('REQ-CAVE-001 $board serves the entrance on its drawn cell', async (cave) => {
    const player = await heroBeside(cave);

    expect(await servedAt(player, cave)).toEqual([
      {
        id: `${player.boardId}:${cave.at.columnIndex}:${cave.at.rowIndex}`,
        kind: 'cave-entrance',
        coordinates: cave.at,
        options: ['weapon', 'shield'].map((slot) => ({
          toolId: `${player.heroId}:hand:${slot}`,
          action: 'ENTER',
        })),
      },
    ]);
  });

  it.each(CAVES)('REQ-CAVE-001 with OFF $board serves a boulder for the entrance', async (cave) => {
    const player = await heroBeside(cave);

    await switchPortals(player, 'OFF');

    expect(await servedAt(player, cave)).toEqual([
      {
        id: `${player.boardId}:${cave.at.columnIndex}:${cave.at.rowIndex}`,
        kind: 'boulder',
        coordinates: cave.at,
        face: 'FRONT',
        options: [],
      },
    ]);
  });

  it.each(
    CAVES.flatMap((cave) => (['ON', 'OFF'] as const).map((portals) => ({ ...cave, portals }))),
  )('REQ-CAVE-001 with $portals a step onto the cell in $board is refused', async (cave) => {
    const player = await heroBeside(cave);
    await switchPortals(player, cave.portals);

    const refused = await walkTo(player.userId, player.heroId, cave.at);

    expect(refused).toMatchObject({
      result: 'rejected',
      code: 'NO_ROUTE',
      hero: { coordinates: cave.beside },
    });
  });

  describe('REQ-CAVE-004 no other command takes the hero into a dungeon', () => {
    it('REQ-CAVE-004 WORLD_ENTER does not open a cave', async () => {
      const player = await heroBeside(CAVES[0]);
      const before = await storedState(player);

      const refused = await send(player, 'WORLD_ENTER', { locationKey: 'cave' });

      expect(refused.result).toBe('rejected');
      expect(await storedState(player)).toEqual(before);
    });

    it('REQ-CAVE-004 WORLD_ACTION with ENTER is refused', async () => {
      const player = await heroBeside(CAVES[0]);
      const before = await storedState(player);

      const refused = send(player, 'WORLD_ACTION', {
        coordinates: CAVES[0].at,
        actionType: 'ENTER',
        toolKey: 'hand',
      });

      await expect(refused).rejects.toMatchObject({ code: 'INVALID_COMMAND' });
      expect(await storedState(player)).toEqual(before);
    });
  });

  describe('REQ-CAVE-006 a step returns the tokens that it reveals', () => {
    const FAR = { columnIndex: 13, rowIndex: 4 };
    const NEAR = { columnIndex: 12, rowIndex: 3 };
    const [{ beside: BESIDE }] = CAVES;
    const heroAt = (beside: Hex) =>
      heroBeside({ board: 'silesia', beside } as Pick<Entrance, 'board' | 'beside'>);
    const entranceServed = (player: Player) => servedAt(player, CAVES[0]);

    it('REQ-CAVE-006 WORLD_MOVE_TO returns the entrance as the next snapshot serves it', async () => {
      const player = await heroAt(NEAR);
      const before = await entranceServed(player);

      const stepped = await walkTo(player.userId, player.heroId, BESIDE);

      expect(before).toEqual([]);
      expect(stepped.revealedTokens).toMatchObject([
        { kind: 'cave-entrance', options: [{ action: 'ENTER' }, { action: 'ENTER' }] },
      ]);
      expect(stepped.revealedTokens).toEqual(await entranceServed(player));
    });

    it('REQ-CAVE-006 covered hands get no option in the answer', async () => {
      const player = await heroAt(NEAR);
      await equip(player, 'weapon', 'shield');

      const stepped = await walkTo(player.userId, player.heroId, BESIDE);

      expect(stepped.revealedTokens).toMatchObject([{ kind: 'cave-entrance', options: [] }]);
    });

    it('REQ-CAVE-006 a step that leaves the entrance under fog does not return it', async () => {
      const player = await heroAt(FAR);

      const stepped = await walkTo(player.userId, player.heroId, NEAR);

      expect(stepped).toMatchObject({ result: 'applied', revealedTokens: [] });
      expect(stepped.revealed.length).toBeGreaterThan(0);
    });

    it('REQ-CAVE-006 a step with KNOWLEDGE returns the entrance', async () => {
      const player = await heroAt(NEAR);
      const { userId, heroId } = player;
      const { revision, state } = await progressOf(userId, heroId);
      const { knowledge } = state as ProgressState;
      const action = { kind: 'step', target: BESIDE };

      const stepped = await kit.service.execute(userId, {
        commandId: randomUUID(),
        heroId,
        aggregate: 'progress',
        expectedRevision: revision,
        command: { type: 'KNOWLEDGE', payload: { heroId, revision: knowledge.revision, action } },
      });

      const entrance = await entranceServed(player);
      expect(entrance).toHaveLength(1);
      expect(stepped).toMatchObject({ result: 'applied', revealedTokens: entrance });
    });
  });

  describe('REQ-CAVE the hero enters a small cave and leaves it', () => {
    const [CAVE] = CAVES;

    async function willOf({ userId, heroId }: Player) {
      return ((await progressOf(userId, heroId)).state as ProgressState).knowledge.current;
    }

    async function setWill({ heroId }: Player, current: number) {
      await kit.db.transaction(async (tx) => {
        const { progress } = await loadAggregatesForUpdate(tx, heroId, ['progress']);
        const { revision, state } = progress!;
        const knowledge = { ...state.knowledge, current };
        await saveAggregate(tx, heroId, 'progress', revision, { ...state, knowledge });
      });
    }

    const exitIn = ({ tokens }: Pick<ClientWorldSnapshot, 'tokens'>) =>
      tokens.find(({ kind }) => kind === 'cave-exit')!;

    async function insideCave(cave: Entrance = CAVE) {
      const player = await heroBeside(cave);
      const entered = await enter(player, optionOn(player, cave));
      const snapshot = entered.travel!.world;
      const { id: targetId } = exitIn(snapshot);
      return { player, entered, snapshot, exit: { ...optionOn(player, cave), targetId } };
    }

    it.each(CAVES)('REQ-CAVE-012 the entrance of $board takes 2 Will', async (cave) => {
      const player = await heroBeside(cave);
      const before = await willOf(player);

      const entered = await enter(player, optionOn(player, cave));

      expect(entered).toMatchObject({ result: 'applied', travel: { locationKey: 'cave' } });
      expect(await willOf(player)).toBe(before - 2);
    });

    it('REQ-CAVE-012 the same hero token stands in the cave beside the exit', async () => {
      const { player, entered, snapshot } = await insideCave();

      const placement = await readServerDocument(kit.db, player.expeditionId, 'srv-placement');

      const kinds = snapshot.tokens.map(({ kind }) => kind);
      expect(kinds.filter((kind) => kind !== 'boulder').sort()).toEqual(['cave-exit', 'hero']);
      expect(kinds.filter((kind) => kind === 'boulder').length % 5).toBe(0);
      expect(snapshot.tokens.map(({ id }) => id)).toContain(player.heroId);
      expect(placement!.split(`"${player.heroId}"`)).toHaveLength(2);
      expect(hexDistance(entered.hero!.coordinates!, exitIn(snapshot).coordinates)).toBe(1);
    });

    it('REQ-CAVE-013 too little Will changes nothing', async () => {
      const player = await heroBeside(CAVE);
      await setWill(player, 1);
      const before = await storedState(player);

      const refused = await enter(player, optionOn(player, CAVE));

      expect(refused).toMatchObject({ result: 'rejected', code: 'INSUFFICIENT_WILL' });
      expect(await storedState(player)).toEqual(before);
    });

    it.each(CAVES)('REQ-CAVE-014 the exit leads back to the entrance of $board', async (cave) => {
      const { player, exit } = await insideCave(cave);
      const before = await willOf(player);

      const left = await enter(player, exit);

      expect(left).toMatchObject({ result: 'applied', hero: { mapId: player.boardId } });
      expect(hexDistance(left.hero!.coordinates!, cave.at)).toBe(1);
      expect(await willOf(player)).toBe(before);
    });

    it('REQ-CAVE-014 the exit deletes the cave from the save', async () => {
      const { player, snapshot, exit } = await insideCave();

      await enter(player, exit);

      const { blobs } = await storedState(player);
      expect(JSON.stringify(blobs)).not.toContain(snapshot.boardId);
    });

    it('REQ-CAVE-016 a reload keeps the map, the exit and the hero', async () => {
      const { player, snapshot } = await insideCave();

      const reloaded = await new WorldService(kit.db, kit.heroes).snapshot(
        player.userId,
        player.heroId,
      );

      expect(reloaded).toMatchObject(snapshot);
    });

    it('REQ-CAVE-016 a repeated command does not enter or pay twice', async () => {
      const player = await heroBeside(CAVE);
      const { revision } = await progressOf(player.userId, player.heroId);
      const commandId = randomUUID();
      const option = { ...optionOn(player, CAVE), expectedMapId: player.boardId };
      const first = await enter(player, option, commandId, revision);
      const before = await storedState(player);

      const replay = await enter(player, option, commandId, revision);

      expect(replay).toMatchObject({ result: 'applied', replayed: true, hero: first.hero });
      expect(await storedState(player)).toEqual(before);
    });
  });

  describe('REQ-GATE-026 a refusal changes nothing', () => {
    async function expectRefused(
      player: Player,
      option: ReturnType<typeof optionOn>,
      code: string,
    ) {
      const before = await storedState(player);
      const commandId = randomUUID();

      const refused = await enter(player, option, commandId);

      expect(refused).toMatchObject({ result: 'rejected', code, events: [], revealed: [] });
      expect(await storedState(player)).toEqual(before);
      const [entry] = await kit.db
        .select()
        .from(commandJournal)
        .where(eq(commandJournal.commandId, commandId));
      expect(entry).toMatchObject({ result: 'rejected', reason: code, newRevision: null });
    }

    it('REQ-GATE-026 HIDDEN for a target that does not exist', async () => {
      const { player } = await besideSilesiaPortalWithCamp();

      await expectRefused(player, { ...optionOn(player, SILESIA), targetId: 'nothing' }, 'HIDDEN');
    });

    it('REQ-GATE-026 HIDDEN for a portal under fog', async () => {
      const { player } = await besideSilesiaPortalWithCamp();
      whenLoaded(player.boardId, ({ map }) => hideCells(map, SILESIA.at));

      await expectRefused(player, optionOn(player, SILESIA), 'HIDDEN');
    });

    it('REQ-GATE-026 NOT_ADJACENT for a far hero', async () => {
      const { player } = await besideSilesiaPortalWithCamp();
      const { expeditionId, boardId, heroId } = player;
      const held = await readStoredWorld(kit.db, expeditionId, boardId);
      const far = { columnIndex: 9, rowIndex: 8 };
      await storeHeroOn(kit.db, { heroId, expeditionId }, held, far);

      await expectRefused(player, optionOn(player, SILESIA), 'NOT_ADJACENT');
    });

    it('REQ-GATE-026 INVALID_ACTION for a tool that is not on top of a slot', async () => {
      const { player } = await besideSilesiaPortalWithCamp();
      await equip(player, 'weapon');

      await expectRefused(player, optionOn(player, SILESIA), 'INVALID_ACTION');
    });

    it('REQ-GATE-025 REQ-GATE-026 NO_PORTAL_BACK without a portal back', async () => {
      const { player, campId } = await besideSilesiaPortalWithCamp();
      whenLoaded(campId, removePortal(CAMP));

      await expectRefused(player, optionOn(player, SILESIA), 'NO_PORTAL_BACK');
    });

    it('REQ-GATE-025 REQ-GATE-026 NO_ARRIVAL without a free cell beside the portal back', async () => {
      const { player, campId } = await besideSilesiaPortalWithCamp();
      whenLoaded(campId, wallPortalIn(CAMP));

      await expectRefused(player, optionOn(player, SILESIA), 'NO_ARRIVAL');
    });
  });
});
