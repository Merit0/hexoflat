import { openBoard } from '@hexoflat/engine/world/open-board';
import { readSavedStacks } from './placement-documents';
import { SaveDocumentInvalidError } from '@hexoflat/engine/world/save-document-error';
import { readWorldIndex } from './world-index';
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import {
  EHexActionTypeForTests,
  deserializeWorld,
  onHeldMap,
  placeHeroIn,
  revealedConnector,
  serializeWorld,
  serializeWorldDocument,
} from './world-test-support';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { contentKey } from '@hexoflat/engine/content/content-keys';
import { mintItem, type InventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { testItemToken } from '@hexoflat/engine/tokens/item-token-test-setup';
import type { GameDay } from '@hexoflat/engine/game-day/game-day-state';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { commandJournal, expeditionBlobs, heroAggregates, itemLedger } from '../db/schema';
import {
  ensureExpedition,
  patchBlobs,
  loadBlobs,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { createTestKit, envelope, type TestKit } from '../player/player-test-kit';
import {
  deleteWorldDocuments,
  expeditionGame,
  loadWorldDocument,
  readStoredWorldHeader,
  saveWorldDocument,
} from './world-documents';
import * as worldDocuments from './world-documents';
import { readStoredWorld, storeHeroOn, withLoadedTestCell } from './world-test-support';
import { WorldService, worldResponseSchema, type WorldResponse } from './world.service';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { clientWorldSnapshotSchema } from '@hexoflat/engine/world/server-world';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { parseBoardRows } from '@hexoflat/engine/boards/board-rows';
import { resolveStaticDrawingCell } from '@hexoflat/engine/boards/build-static-board';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { SILESIA_BOARD } from '@hexoflat/engine/content/boards/static/silesia';
import {
  coverTestToken,
  putTestToken,
  testGame,
} from '@hexoflat/engine/world/game-boards-test-setup';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { ACTION_STARTERS } from '@hexoflat/engine/registry/action-starters-registry';
import { FinishPendingActionsFeature } from '@hexoflat/engine/features/resource-features/finish-pending-actions-feature';
import { croupierOf } from '@hexoflat/engine/world/game-boards';

const dbAvailable = inject('dbAvailable');

describe.skipIf(!dbAvailable)('the world the server holds (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  const progressRevision = async (userId: string, heroId: string) =>
    (await kit.service.snapshot(userId, heroId)).aggregates.progress!.revision;

  async function send(
    userId: string,
    heroId: string,
    type: string,
    payload: Record<string, unknown>,
    options: { revision?: number; commandId?: string } = {},
  ): Promise<WorldResponse> {
    const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    const response = await world.execute(userId, {
      commandId: options.commandId ?? randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: options.revision ?? progress.revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, progress.state) } },
    });
    return worldResponseSchema.parse(response);
  }

  const enter = (userId: string, heroId: string, locationKey: string) =>
    send(userId, heroId, 'WORLD_ENTER', { locationKey });

  async function arrive(userId: string, heroId: string, locationKey: string) {
    await placeHeroIn(world, userId, heroId, locationKey);
    return enter(userId, heroId, locationKey);
  }

  async function placeBesideHero(userId: string, heroId: string, key: string) {
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const presence = (
      (await kit.service.snapshot(userId, heroId)).aggregates.progress!.state as {
        presence: { mapId: string };
      }
    ).presence;
    const raw = await readServerDocument(kit.db, expeditionId, `srv-world:${presence.mapId}`);
    const loaded = deserializeWorld(JSON.parse(raw!));
    const spot = getHexNeighbors(loaded.heroCoordinates!).find((hex) => {
      const tile = loaded.map.cells.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return !!tile && tokenIdOn(loaded.map, tile) === null && tile.terrain === 'ground';
    })!;
    const tile = loaded.map.cells.find(
      (t) =>
        t.coordinates.columnIndex === spot.columnIndex && t.coordinates.rowIndex === spot.rowIndex,
    )!;
    putTestToken(
      loaded.map,
      tile,
      HexObjectFactory.create(
        fixtureTokenId(key, spot),
        key as never,
        key === HEXOBJECT_KEYS.CAVE_ENTRANCE ? { delveProfileId: 'silesia-cave-north' } : undefined,
      ),
    );
    tile.isRevealed = true;
    await kit.db.transaction((tx) =>
      writeServerDocument(
        tx,
        expeditionId,
        `srv-world:${presence.mapId}`,
        JSON.stringify(serializeWorldDocument(loaded)),
      ),
    );
    return { spot, expeditionId, mapId: presence.mapId };
  }

  it('builds the map itself on the first entry, puts the hero at the entry, and gives the same map next time', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const first = await arrive(userId, heroId, 'silesia');
    expect(first.result).toBe('applied');
    expect(first.hero).toMatchObject({ locationKey: 'silesia' });
    expect(first.hero!.coordinates).not.toBeNull();
    const again = await arrive(userId, heroId, 'silesia');
    expect(again.hero!.mapId).toBe(first.hero!.mapId);
    const other = (await world.ensure(userId, heroId, 'camping')) as { boardId: string };
    expect(other.boardId).not.toBe(first.hero!.mapId);
    expect((await enter(userId, heroId, 'camping')).code).toBe('HERO_ELSEWHERE');
  });

  it('keeps the server maps away from the browser: it can neither read nor write them', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await arrive(userId, heroId, 'silesia');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    expect(Object.keys(await loadBlobs(kit.db, expeditionId))).toEqual([]);
    const rows = await kit.db
      .select()
      .from(expeditionBlobs)
      .where(eq(expeditionBlobs.expeditionId, expeditionId));
    const keys = rows.map((row) => row.key);
    expect(keys).toContain('srv-index');
    expect(keys.some((key) => key.startsWith('srv-world:'))).toBe(true);
    await expect(patchBlobs(kit.db, expeditionId, { 'srv-index': '{}' }, [])).rejects.toMatchObject(
      {
        code: 'BAD_KEY',
      },
    );
    await expect(patchBlobs(kit.db, expeditionId, {}, ['srv-index'])).rejects.toMatchObject({
      code: 'BAD_KEY',
    });
  });

  it('refuses a step before the hero has entered any world', async () => {
    const { userId, heroId } = await kit.newPlayer();
    using loading = vi.spyOn(worldDocuments, 'loadWorldDocument');
    const result = await send(userId, heroId, 'WORLD_MOVE_TO', {
      target: { columnIndex: 1, rowIndex: 1 },
    });
    expect(result).toMatchObject({ result: 'rejected', code: 'NO_WORLD' });
    expect(result).not.toHaveProperty('reach');
    expect(loading).not.toHaveBeenCalled();
  });

  async function firstStepTarget(userId: string, heroId: string) {
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const presence = (
      (await kit.service.snapshot(userId, heroId)).aggregates.progress!.state as {
        presence: { mapId: string };
      }
    ).presence;
    const loaded = deserializeWorld(
      JSON.parse((await readServerDocument(kit.db, expeditionId, `srv-world:${presence.mapId}`))!),
    );
    return getHexNeighbors(loaded.heroCoordinates!).find((hex) => {
      const tile = loaded.map.cells.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return (
        !!tile &&
        tile.isRevealed &&
        tokenIdOn(loaded.map, tile) === null &&
        tile.terrain === 'ground'
      );
    })!;
  }

  it('REQ-MOVE-33 rebuilds reach from the new hex after a walk', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await arrive(userId, heroId, 'silesia');
    const before = clientWorldSnapshotSchema.parse(await world.ensure(userId, heroId, 'silesia'));
    const target = await firstStepTarget(userId, heroId);
    const walked = await send(userId, heroId, 'WORLD_MOVE_TO', { target });
    const after = await world.snapshot(userId, heroId);

    expect(walked.reach).toContainEqual({
      at: before.heroCoordinates,
      via: target,
      steps: 1,
      cost: 1,
    });
    expect(after).toMatchObject({ reach: walked.reach });
  });

  async function knowledgeStep(userId: string, heroId: string, target: IHexCoordinates) {
    const current = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    const { knowledge } = current.state as ProgressState;
    return kit.service.execute(
      userId,
      envelope(
        heroId,
        'KNOWLEDGE',
        {
          revision: knowledge.revision,
          action: { kind: 'step', target },
        },
        current.revision,
        { aggregate: 'progress' },
      ),
    );
  }

  async function reachProof() {
    const player = await kit.newPlayer();
    await kit.service.snapshot(player.userId, player.heroId);
    const expeditionId = await ensureExpedition(kit.db, player.userId, player.heroId);
    const held = createServerWorld(
      'silesia',
      '7dc80172-4cf3-4f4c-9a9a-12f1b3c58ccc',
      'reach-proof',
      player.heroId,
      { equip: {} },
      testGame(),
    );
    held.map.tileAt(proofStart)!.isRevealed = true;
    held.map.tileAt(proofStep)!.isRevealed = true;
    held.map.tileAt(proofStep)!.movementBlocked = false;
    held.map.tileAt(proofHidden)!.isRevealed = false;
    return { player: { ...player, expeditionId }, held };
  }

  const proofStart = { columnIndex: 8, rowIndex: 1 };
  const proofStep = { columnIndex: 9, rowIndex: 1 };
  const proofHidden = { columnIndex: 10, rowIndex: 1 };

  it('REQ-CMD-01 reloads the game token sequence after its source board is deleted', async () => {
    const { player, held } = await reachProof();
    const { expeditionId } = player;
    const tile = held.map.tileAt(proofStep)!;
    const placed = croupierOf(held.map).placeNewToken(held.map, tile.coordinates, (id) =>
      HexObjectFactory.create(id, HEXOBJECT_KEYS.ROCK),
    );
    await kit.db.transaction(async (tx) => {
      await saveWorldDocument(tx, expeditionId, held);
      await deleteWorldDocuments(tx, expeditionId, [held.mapId]);
    });

    const next = await kit.db.transaction(
      async (tx) => (await expeditionGame(tx, expeditionId)).croupier.nextTokenSerial,
    );

    expect(placed).toMatchObject({ kind: 'PLACED', token: { id: 'play:t1' } });
    expect(next).toBe(2);
  });

  it('REQ-SAVE-29 saves and reloads a cell stack separately from its board', async () => {
    const { player, held } = await reachProof();
    const { expeditionId, heroId } = player;
    const tile = held.map.tileAt(proofStep)!;
    putTestToken(held.map, tile, HexObjectFactory.create('upper', HEXOBJECT_KEYS.TREE));
    coverTestToken(held.map, tile, HexObjectFactory.create('lower', HEXOBJECT_KEYS.ROCK));
    await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));

    const reloaded = await kit.db.transaction(async (tx) => {
      const stored = await readStoredWorldHeader(tx, expeditionId, held.mapId);
      const stacks = await readSavedStacks(tx, expeditionId, held.mapId);
      const game = testGame();
      const world = openBoard(
        { kind: 'STORED', document: stored!.document, stacks },
        { heroId, sight: { equip: {} }, game },
      );
      return game.tokens.stackAt(world.map, proofStep).map(({ id }) => id);
    });

    expect(reloaded).toEqual(['lower', 'upper']);
    const raw = await readServerDocument(kit.db, expeditionId, `srv-world:${held.mapId}`);
    const stored = JSON.parse(raw!) as { board: unknown };
    expect(stored.board).not.toHaveProperty('tokens');
  });

  it('REQ-SAVE-29 refuses a saved token of a disabled kind with a typed error', async () => {
    const { player, held } = await reachProof();
    const { expeditionId, heroId } = player;
    const tile = held.map.tileAt(proofStep)!;
    putTestToken(held.map, tile, HexObjectFactory.create('rock', HEXOBJECT_KEYS.ROCK));
    await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));

    const loading = kit.db.transaction((tx) =>
      loadWorldDocument(tx, { expeditionId, heroId, mapId: held.mapId, presence: null }),
    );

    await expect(loading).rejects.toBeInstanceOf(SaveDocumentInvalidError);
  });

  it('REQ-MOVE-51 WORLD_ACTION returns reach through the cell freed by a pickup', async () => {
    const { player, held } = await reachProof();
    const { userId, heroId } = player;
    await storeHeroOn(kit.db, player, held, proofStart);
    const key = HEXOBJECT_KEYS.HEALTH_BOTTLE;
    const take = EHexActionTypeForTests.TAKE;
    const loadWorldDocument = worldDocuments.loadWorldDocument;
    let removed = false;
    using loading = vi.spyOn(worldDocuments, 'loadWorldDocument');
    loading.mockImplementation(async (tx, input) => {
      const loaded = await loadWorldDocument(tx, input);
      if (loaded?.mapId === held.mapId && !removed) {
        testGame().load(loaded);
        putTestToken(
          loaded.map,
          loaded.map.tileAt(proofStep)!,
          HexObjectFactory.create(fixtureTokenId(key, proofStep), key),
        );
      }
      return loaded;
    });
    const startTake = ACTION_STARTERS[take];
    using starting = vi.spyOn(ACTION_STARTERS, take);
    starting.mockImplementation((tile, tool, now, ctx) => {
      const started = startTake(tile, tool, now, ctx);
      if (started.ok) {
        new FinishPendingActionsFeature(ctx.map).finish({ ...ctx, now: started.endsAt });
        removed = tokenIdOn(ctx.map, tile) === null;
      }
      return started;
    });
    const before = (await world.snapshot(userId, heroId)) as Pick<WorldResponse, 'reach'>;
    expect(before.reach).not.toContainEqual(expect.objectContaining({ at: proofStep }));

    const taken = await send(userId, heroId, 'WORLD_ACTION', {
      coordinates: proofStep,
      actionType: take,
      toolKey: HEXOBJECT_KEYS.HAND,
    });

    expect(taken.result, taken.code).toBe('applied');
    expect(removed).toBe(true);
    expect(taken.reach).toContainEqual(expect.objectContaining({ at: proofStep, via: proofStart }));
  });

  it('REQ-MOVE-52 WORLD_TICK returns reach for applied and replay replies but does not load on conflict', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const entered = await arrive(userId, heroId, 'silesia');
    const revision = entered.aggregates.progress!.revision;
    const commandId = randomUUID();

    const ticked = await send(userId, heroId, 'WORLD_TICK', {}, { commandId, revision });
    expect(ticked.result).toBe('applied');
    expect(ticked.reach?.length).toBeGreaterThan(0);
    expect(await world.snapshot(userId, heroId)).toMatchObject({ reach: ticked.reach });

    using loading = vi.spyOn(worldDocuments, 'loadWorldDocument');
    const conflict = await send(userId, heroId, 'WORLD_TICK', {}, { revision });
    expect(conflict).toMatchObject({ result: 'conflict', code: 'REVISION_CONFLICT' });
    expect(conflict).not.toHaveProperty('reach');
    expect(loading).not.toHaveBeenCalled();

    const replay = await send(userId, heroId, 'WORLD_TICK', {}, { commandId, revision });
    expect(replay).toMatchObject({ replayed: true, hero: ticked.hero, reach: ticked.reach });
    expect(loading).toHaveBeenCalledOnce();
  });

  it('REQ-MOVE-34 refuses a hidden KNOWLEDGE landing without changing world or progress', async () => {
    const { player, held } = await reachProof();
    await storeHeroOn(kit.db, player, held, proofStep);
    const before = await kit.service.snapshot(player.userId, player.heroId);
    expect(held.map.tileAt(proofHidden)?.isRevealed).toBe(false);

    const moved = await knowledgeStep(player.userId, player.heroId, proofHidden);

    expect(moved).toMatchObject({ result: 'rejected', code: 'BLOCKED' });
    expect(await kit.service.snapshot(player.userId, player.heroId)).toEqual(before);
    const saved = await readStoredWorld(kit.db, player.expeditionId, held.mapId);
    expect(saved.heroCoordinates).toEqual(proofStep);
    expect(saved.map.tileAt(proofHidden)?.isRevealed).toBe(false);
  });

  it('REQ-MOVE-35 reveals 10:1 after the explored reach-proof step like WORLD_MOVE_TO', async () => {
    const { player, held } = await reachProof();
    const reference = await reachProof();
    await storeHeroOn(kit.db, player, held, proofStart);
    await storeHeroOn(kit.db, reference.player, reference.held, proofStart);
    const walked = await send(reference.player.userId, reference.player.heroId, 'WORLD_MOVE_TO', {
      target: proofStep,
    });

    const moved = await knowledgeStep(player.userId, player.heroId, proofStep);
    const saved = await readStoredWorld(kit.db, player.expeditionId, held.mapId);

    expect({ knowledge: moved.code, walk: walked.code }).toEqual({
      knowledge: undefined,
      walk: undefined,
    });
    expect(moved.revealed).toEqual(walked.walk?.steps[0].revealed);
    expect(moved.revealed).toContainEqual(expect.objectContaining({ coordinates: proofHidden }));
    expect(saved.heroCoordinates).toEqual(proofStep);
    expect(saved.map.tileAt(proofHidden)?.isRevealed).toBe(true);
  });

  it('REQ-MOVE-39 refuses a KNOWLEDGE step onto an impassable explored hex', async () => {
    const { player, held } = await reachProof();
    await storeHeroOn(kit.db, player, held, proofStart);
    using blocked = withLoadedTestCell(held.mapId, proofStep, { terrain: 'water' });

    const moved = await knowledgeStep(player.userId, player.heroId, proofStep);

    expect(blocked).toHaveBeenCalled();
    expect(moved).toMatchObject({ result: 'rejected', code: 'BLOCKED' });
  });

  it('REQ-MOVE-40 a KNOWLEDGE step into a watcher zone triggers the world ambush', async () => {
    const { player, held } = await reachProof();
    await storeHeroOn(kit.db, player, held, proofStart);
    const key = contentKey('archer-watch');
    const loadWorldDocument = worldDocuments.loadWorldDocument;
    using watcher = vi.spyOn(worldDocuments, 'loadWorldDocument');
    watcher.mockImplementation(async (tx, input) => {
      const loaded = await loadWorldDocument(tx, input);
      if (loaded && loaded.mapId === held.mapId) {
        testGame().load(loaded);
        const tile = loaded.map.tileAt(proofHidden)!;
        putTestToken(
          loaded.map,
          tile,
          HexObjectFactory.create(fixtureTokenId(key, proofHidden), key),
        );
      }
      return loaded;
    });

    const moved = await knowledgeStep(player.userId, player.heroId, proofStep);

    expect(moved, moved.code).toMatchObject({ result: 'applied', reach: [] });
    expect(moved.events.find(({ type }) => type === 'AMBUSH')).toEqual({
      type: 'AMBUSH',
      payload: {},
    });
    expect(await readStoredWorld(kit.db, player.expeditionId, held.mapId)).toMatchObject({
      heroCoordinates: proofStep,
      engagement: { ambush: true },
    });
  });

  it('REQ-MOVE-41 a non-crossing replay returns the current hero and reach', async () => {
    const { player, held } = await reachProof();
    await storeHeroOn(kit.db, player, held, proofStart);
    const options = {
      commandId: randomUUID(),
      revision: await progressRevision(player.userId, player.heroId),
    };
    await send(player.userId, player.heroId, 'WORLD_MOVE_TO', { target: proofStep }, options);
    const current = await send(player.userId, player.heroId, 'WORLD_MOVE_TO', {
      target: proofHidden,
    });

    const replay = await send(
      player.userId,
      player.heroId,
      'WORLD_MOVE_TO',
      { target: proofStep },
      options,
    );

    expect(current.hero?.coordinates).toEqual(proofHidden);
    expect(replay).toMatchObject({ replayed: true, hero: current.hero, reach: current.reach });
    expect(replay.travel).toBeUndefined();
  });

  it('walks one hex on the server map: Will, steps, fog and place change together, and survive a reload', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await arrive(userId, heroId, 'silesia');
    const target = await firstStepTarget(userId, heroId);
    const stepped = await send(userId, heroId, 'WORLD_MOVE_TO', { target });
    expect(stepped.result).toBe('applied');
    expect(stepped.hero!.coordinates).toEqual(target);

    const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!.state as {
      steps: number;
      presence: { coordinates: unknown };
      knowledge: { current: number };
    };
    expect(progress.steps).toBe(1);
    expect(progress.knowledge.current).toBe(49);
    expect(progress.presence.coordinates).toEqual(target);
    const snapshot = (await world.snapshot(userId, heroId)) as { heroCoordinates: unknown };
    expect(snapshot.heroCoordinates).toEqual(target);
  });

  function snapshotCells(body: unknown) {
    const { cells } = body as { cells: unknown };
    return clientWorldSnapshotSchema.shape.cells.parse(cells);
  }

  it('REQ-WB-0B returns exactly the cells that changed from hidden to revealed after a step', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await arrive(userId, heroId, 'silesia');
    const target = await firstStepTarget(userId, heroId);
    const before = snapshotCells(await world.snapshot(userId, heroId));
    const hidden = new Set(
      before
        .filter(({ kind }) => kind === 'hidden')
        .map(({ coordinates }) => coordinateKey(coordinates)),
    );

    const stepped = await send(userId, heroId, 'WORLD_MOVE_TO', { target });
    const after = snapshotCells(await world.snapshot(userId, heroId));

    expect(stepped.result).toBe('applied');
    expect(stepped.revealed.length).toBeGreaterThan(0);
    expect(stepped.revealed).toEqual(
      after.filter(
        ({ coordinates, kind }) => kind === 'revealed' && hidden.has(coordinateKey(coordinates)),
      ),
    );
  });

  it('REQ-WB-0B returns an empty list when a step opens no fog', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const entered = await arrive(userId, heroId, 'silesia');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const held = await readStoredWorld(kit.db, expeditionId, entered.hero!.mapId);
    for (const tile of held.map.cells) tile.isRevealed = true;
    await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));
    const target = await firstStepTarget(userId, heroId);

    const stepped = await send(userId, heroId, 'WORLD_MOVE_TO', { target });

    expect(stepped).toMatchObject({ result: 'applied', revealed: [] });
  });

  it('REQ-MOVE-15 refuses a hex outside the board and changes nothing', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await arrive(userId, heroId, 'silesia');
    const before = await progressRevision(userId, heroId);
    const far = await send(userId, heroId, 'WORLD_MOVE_TO', {
      target: { columnIndex: 200, rowIndex: 200 },
    });
    expect(far).toMatchObject({ result: 'rejected', code: 'NO_ROUTE' });
    expect(await progressRevision(userId, heroId)).toBe(before);
  });

  async function surfaceConnector(userId: string, heroId: string, side: 'N' | 'W') {
    const entered = await arrive(userId, heroId, 'silesia');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const held = await readStoredWorld(kit.db, expeditionId, entered.hero!.mapId);
    return { expeditionId, held, ...revealedConnector(held, side) };
  }

  it('REQ-MOVE-09 reports crossing fog inside the step and returns the neighbour snapshot', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const { expeditionId, held, exit, approach } = await surfaceConnector(userId, heroId, 'W');
    const hidden = held.map.cells.find(
      (tile) =>
        tile !== approach &&
        tile.terrain === 'ground' &&
        getHexNeighbors(exit.coordinates).some(
          (hex) => coordinateKey(tile.coordinates) === coordinateKey(hex),
        ),
    )!;
    hidden.isRevealed = false;
    await storeHeroOn(kit.db, { heroId, expeditionId }, held, approach.coordinates);

    const result = await send(userId, heroId, 'WORLD_MOVE_TO', { target: exit.coordinates });

    expect(result).toMatchObject({
      result: 'applied',
      revealed: [],
      walk: {
        stopReason: 'MAP_CONNECTOR',
        steps: [{ coordinates: exit.coordinates }],
      },
      hero: { locationKey: 'silesia-west' },
      travel: { locationKey: 'silesia-west', world: { boardId: result.hero!.mapId } },
    });
    expect(result.walk!.steps[0].revealed).toContainEqual(
      expect.objectContaining({ coordinates: hidden.coordinates }),
    );
    expect(await world.snapshot(userId, heroId)).toMatchObject(result.travel!.world);
  });

  it.each(['WORLD_MOVE_TO', 'WORLD_TRAVEL'] as const)(
    'REQ-MOVE-16 %s replays the crossing from the current destination board',
    async (type) => {
      const { userId, heroId } = await kit.newPlayer();
      const { expeditionId, held, exit, approach } = await surfaceConnector(userId, heroId, 'N');
      const isWalk = type === 'WORLD_MOVE_TO';
      await storeHeroOn(
        kit.db,
        { heroId, expeditionId },
        held,
        isWalk ? approach.coordinates : exit.coordinates,
      );
      const payload = {
        ...(isWalk ? { target: exit.coordinates } : { via: { kind: 'exit' } }),
        expectedMapId: held.mapId,
      };
      const options = { commandId: randomUUID(), revision: await progressRevision(userId, heroId) };
      const first = await send(userId, heroId, type, payload, options);
      expect(first.reach?.length).toBeGreaterThan(0);
      expect(first.reach).toEqual(first.travel?.world.reach);
      const destination = await readStoredWorld(kit.db, expeditionId, first.hero!.mapId);
      const cell = destination.map.cells.find((tile) => !tile.isRevealed)!;
      cell.isRevealed = true;
      await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, destination));

      const replay = await send(userId, heroId, type, payload, options);

      expect(replay).toMatchObject({
        result: 'applied',
        replayed: true,
        hero: first.hero,
        events: first.events,
        revealed: [],
      });
      expect(replay.walk).toEqual(first.walk);
      expect(replay.travel!.world.cells).toContainEqual(
        expect.objectContaining({ coordinates: cell.coordinates, kind: 'revealed' }),
      );
      expect(replay.travel!.world).not.toEqual(first.travel!.world);
      expect(await progressRevision(userId, heroId)).toBe(first.aggregates.progress!.revision);
      const [row] = await kit.db
        .select()
        .from(commandJournal)
        .where(eq(commandJournal.commandId, options.commandId));
      expect(JSON.stringify(row.events)).not.toContain('"cells":');
    },
  );

  it('REQ-MOVE-16 a repeated route returns the same travel snapshot while the board is unchanged', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const { expeditionId, held, exit, approach } = await surfaceConnector(userId, heroId, 'N');
    await storeHeroOn(kit.db, { heroId, expeditionId }, held, approach.coordinates);
    const payload = { target: exit.coordinates, expectedMapId: held.mapId };
    const options = { commandId: randomUUID(), revision: await progressRevision(userId, heroId) };
    const first = await send(userId, heroId, 'WORLD_MOVE_TO', payload, options);

    const replay = await send(userId, heroId, 'WORLD_MOVE_TO', payload, options);

    expect(first).toMatchObject({ result: 'applied', travel: { locationKey: 'silesia-north' } });
    expect(replay).toMatchObject({ replayed: true, aggregates: first.aggregates });
    expect(replay.travel).toEqual(first.travel);
  });

  it('REQ-MOVE-24 crosses from the occupied connector without a step', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const { expeditionId, held, exit } = await surfaceConnector(userId, heroId, 'W');
    await storeHeroOn(kit.db, { heroId, expeditionId }, held, exit.coordinates);
    const before = await presenceOf(userId, heroId);

    const result = await send(userId, heroId, 'WORLD_MOVE_TO', { target: exit.coordinates });

    expect(result).toMatchObject({
      result: 'applied',
      walk: { stopReason: 'MAP_CONNECTOR', steps: [] },
      travel: { locationKey: 'silesia-west', world: { boardId: result.hero!.mapId } },
      aggregates: { progress: { state: { knowledge: before.knowledge } } },
    });
    expect(await world.snapshot(userId, heroId)).toMatchObject(result.travel!.world);
  });

  it('REQ-MOVE-25 replays a gate crossing without applying it again', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const entered = await arrive(userId, heroId, 'silesia');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const held = await readStoredWorld(kit.db, expeditionId, entered.hero!.mapId);
    const key = HEXOBJECT_KEYS.CAMPING_ENTRANCE;
    const grid = parseBoardRows(SILESIA_BOARD.rows);
    const { coordinates: spot } = held.map.cells.find(
      ({ coordinates }) =>
        resolveStaticDrawingCell(SILESIA_BOARD, grid, coordinates).hexobject?.hexobjectKey === key,
    )!;
    const approach = getHexNeighbors(spot).find(
      (hex) => held.map.tileAt(hex)?.terrain === 'ground',
    )!;
    await storeHeroOn(kit.db, { heroId, expeditionId }, held, approach);
    const loadWorldDocument = worldDocuments.loadWorldDocument;
    using gateFixture = vi.spyOn(worldDocuments, 'loadWorldDocument');
    gateFixture.mockImplementation(async (tx, input) => {
      const source = await loadWorldDocument(tx, input);
      if (!source || input.mapId !== held.mapId) return source;
      testGame().load(source);
      const gate = source.map.tileAt(spot)!;
      putTestToken(source.map, gate, HexObjectFactory.create(fixtureTokenId(key, spot), key));
      gate.isRevealed = true;
      return source;
    });
    const payload = {
      expectedMapId: entered.hero!.mapId,
      via: { kind: 'gate', coordinates: spot },
    };
    const options = { commandId: randomUUID(), revision: await progressRevision(userId, heroId) };
    const first = await send(userId, heroId, 'WORLD_TRAVEL', payload, options);

    const replay = await send(userId, heroId, 'WORLD_TRAVEL', payload, options);

    expect(first, first.code).toMatchObject({
      result: 'applied',
      travel: { locationKey: 'camping' },
    });
    expect(replay).toMatchObject({
      result: 'applied',
      replayed: true,
      travel: first.travel,
      hero: first.hero,
      aggregates: first.aggregates,
    });
  });

  it('REQ-MOVE-26 replays the board the hero stands on after the original destination is deleted', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const { expeditionId, held, exit, approach } = await surfaceConnector(userId, heroId, 'W');
    await storeHeroOn(kit.db, { heroId, expeditionId }, held, approach.coordinates);
    const payload = { target: exit.coordinates, expectedMapId: held.mapId };
    const options = { commandId: randomUUID(), revision: await progressRevision(userId, heroId) };
    const first = await send(userId, heroId, 'WORLD_MOVE_TO', payload, options);
    expect(first).toMatchObject({ result: 'applied', travel: { locationKey: 'silesia-west' } });
    const current = await arrive(userId, heroId, 'camping');
    const currentSnapshot = await world.snapshot(userId, heroId);
    await kit.db.transaction((tx) => deleteWorldDocuments(tx, expeditionId, [first.hero!.mapId]));

    const replay = await send(userId, heroId, 'WORLD_MOVE_TO', payload, options);

    expect(replay).toMatchObject({
      result: 'applied',
      replayed: true,
      walk: first.walk,
      hero: current.hero,
      travel: { locationKey: 'camping', world: { boardId: current.hero!.mapId } },
      aggregates: current.aggregates,
    });
    expect(currentSnapshot).toMatchObject(replay.travel!.world);
  });

  it('REQ-MOVE-28 fails with NO_WORLD when the replay cannot load the current board', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const { expeditionId, held, exit, approach } = await surfaceConnector(userId, heroId, 'W');
    await storeHeroOn(kit.db, { heroId, expeditionId }, held, approach.coordinates);
    const payload = { target: exit.coordinates, expectedMapId: held.mapId };
    const options = { commandId: randomUUID(), revision: await progressRevision(userId, heroId) };
    const first = await send(userId, heroId, 'WORLD_MOVE_TO', payload, options);
    expect(first).toMatchObject({ result: 'applied', travel: { locationKey: 'silesia-west' } });
    await kit.db.transaction((tx) => deleteWorldDocuments(tx, expeditionId, [first.hero!.mapId]));

    using loading = vi.spyOn(worldDocuments, 'loadWorldDocument');
    await expect(send(userId, heroId, 'WORLD_MOVE_TO', payload, options)).rejects.toMatchObject({
      code: 'NO_WORLD',
    });
    expect(loading).toHaveBeenCalledOnce();
    loading.mockClear();

    const missing = await send(userId, heroId, 'WORLD_TICK', {});

    expect(missing).toMatchObject({ result: 'rejected', code: 'NO_WORLD' });
    expect(missing).not.toHaveProperty('reach');
    expect(loading).toHaveBeenCalledOnce();
  });

  it('REQ-MOVE-17 replays hero and revealed without a walk when the occupied hex is refused', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const entered = await arrive(userId, heroId, 'silesia');
    const { serverNowMs: beforeTime, ...before } = (await world.snapshot(userId, heroId)) as {
      serverNowMs: number;
    };
    const options = { commandId: randomUUID(), revision: await progressRevision(userId, heroId) };
    const payload = { target: entered.hero!.coordinates, expectedMapId: entered.hero!.mapId };

    const rejected = await send(userId, heroId, 'WORLD_MOVE_TO', payload, options);
    const replay = await send(userId, heroId, 'WORLD_MOVE_TO', payload, options);

    expect(rejected).toMatchObject({
      result: 'rejected',
      code: 'INVALID_TARGET',
    });
    expect(rejected).not.toHaveProperty('walk');
    expect(rejected).not.toHaveProperty('at');
    expect(replay).toMatchObject({
      result: 'rejected',
      replayed: true,
      code: 'INVALID_TARGET',
      hero: rejected.hero,
      revealed: rejected.revealed,
    });
    expect(replay).not.toHaveProperty('walk');
    const [row] = await kit.db
      .select()
      .from(commandJournal)
      .where(eq(commandJournal.commandId, options.commandId));
    expect(row.events).toContainEqual({
      type: 'WORLD_MOVEMENT_RECEIPT',
      payload: { hero: rejected.hero, revealed: [] },
    });
    expect(await progressRevision(userId, heroId)).toBe(options.revision);
    const { serverNowMs: afterTime, ...after } = (await world.snapshot(userId, heroId)) as {
      serverNowMs: number;
    };
    expect(afterTime).toBeGreaterThanOrEqual(beforeTime);
    expect(after).toEqual(before);
  });

  it('REQ-MOVE-18 keeps the completed step when its connector has no neighbour', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const entered = await arrive(userId, heroId, 'camping');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const held = await readStoredWorld(kit.db, expeditionId, entered.hero!.mapId);
    const target = await firstStepTarget(userId, heroId);
    using connector = withLoadedTestCell(held.mapId, target, { exit: 'N' });

    const result = await send(userId, heroId, 'WORLD_MOVE_TO', { target });

    expect(connector).toHaveBeenCalled();
    expect(result).toMatchObject({
      result: 'applied',
      hero: { mapId: held.mapId, coordinates: target },
      walk: {
        steps: [{ coordinates: target }],
        stopReason: 'TRAVEL_REFUSED',
        code: 'NO_NEIGHBOUR',
      },
    });
    expect(result.travel).toBeUndefined();
  });

  it('REQ-MOVE-10 retries a multi-step command without walking again', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const entered = await arrive(userId, heroId, 'silesia');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const held = await readStoredWorld(kit.db, expeditionId, entered.hero!.mapId);
    const start = { columnIndex: 5, rowIndex: 8 };
    const target = { columnIndex: 8, rowIndex: 8 };
    for (const tile of held.map.cells) tile.isRevealed = true;
    await storeHeroOn(kit.db, { heroId, expeditionId }, held, start);
    const commandId = randomUUID();
    const revision = await progressRevision(userId, heroId);

    const first = await send(userId, heroId, 'WORLD_MOVE_TO', { target }, { commandId, revision });
    const retry = await send(userId, heroId, 'WORLD_MOVE_TO', { target }, { commandId, revision });

    expect(first).toMatchObject({ result: 'applied', walk: { stopReason: 'TARGET_REACHED' } });
    expect(first.walk!.steps.length).toBeGreaterThan(1);
    expect(retry).toMatchObject({ replayed: true, walk: first.walk, hero: first.hero });
    expect(await progressRevision(userId, heroId)).toBe(first.aggregates.progress!.revision);
  });

  it('applies a repeated commandId once and lets only one of ten parallel steps through', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await arrive(userId, heroId, 'silesia');
    const target = await firstStepTarget(userId, heroId);
    const revision = await progressRevision(userId, heroId);
    const commandId = randomUUID();
    const a = await send(userId, heroId, 'WORLD_MOVE_TO', { target }, { revision, commandId });
    const b = await send(userId, heroId, 'WORLD_MOVE_TO', { target }, { revision, commandId });
    expect(a.result).toBe('applied');
    expect(b).toMatchObject({ result: 'applied', replayed: true });

    const second = await enter(userId, heroId, 'silesia');
    expect(second.result).toBe('applied');
    const racing = await Promise.all(
      Array.from({ length: 10 }, () =>
        send(userId, heroId, 'WORLD_TICK', {}, { revision: a.aggregates.progress!.revision + 1 }),
      ),
    );
    expect(racing.filter((r) => r.result === 'applied')).toHaveLength(1);
  });

  describe('a command for a map the hero has left (MAPFIX-2)', () => {
    async function heldState(userId: string, heroId: string) {
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
      const { mapId } = (progress.state as { presence: { mapId: string } }).presence;
      const blobs = await kit.db
        .select()
        .from(expeditionBlobs)
        .where(eq(expeditionBlobs.expeditionId, expeditionId));
      const ledger = await kit.db.select().from(itemLedger).where(eq(itemLedger.heroId, heroId));
      return {
        mapId,
        revision: progress.revision,
        documents: Object.fromEntries(blobs.map((row) => [row.key, row.data])),
        ledger: ledger.length,
      };
    }

    async function leftCamp() {
      const { userId, heroId } = await kit.newPlayer();
      await arrive(userId, heroId, 'camping');
      const target = await firstStepTarget(userId, heroId);
      const camp = (await heldState(userId, heroId)).mapId;
      await arrive(userId, heroId, 'silesia');
      return { userId, heroId, target, camp };
    }

    const MAP_BOUND_SAMPLES: [string, Record<string, unknown>][] = [
      ['WORLD_MOVE_TO', { target: { columnIndex: 1, rowIndex: 1 } }],
      ['REQUEST_EFFORT_STEP', { target: { columnIndex: 1, rowIndex: 1 } }],
      ['ANSWER_EFFORT_STEP', { challengeId: 'effort:hero:1', answer: 12 }],
      [
        'WORLD_ACTION',
        {
          coordinates: { columnIndex: 1, rowIndex: 1 },
          actionType: EHexActionTypeForTests.TAKE,
          toolKey: HEXOBJECT_KEYS.HAND,
        },
      ],
      ['WORLD_TICK', {}],
      ['WORLD_TRAVEL', { via: { kind: 'exit' } }],
      ['WORLD_PORTAL_OPEN', { target: { columnIndex: 1, rowIndex: 1 } }],
      ['WORLD_PORTAL_ENTER', {}],
      ['WORLD_PORTAL_CLOSE', {}],
    ];

    it('REQ-2: refuses every map-bound command naming the left map, and stores nothing', async () => {
      const { userId, heroId, target, camp } = await leftCamp();
      const before = await heldState(userId, heroId);
      expect(before.mapId).not.toBe(camp);
      const samples = MAP_BOUND_SAMPLES.map(
        ([type, payload]) => [type, type === 'WORLD_MOVE_TO' ? { target } : payload] as const,
      );
      for (const [type, payload] of samples) {
        const refused = await send(userId, heroId, type, { ...payload, expectedMapId: camp });
        expect(refused, type).toMatchObject({
          result: 'rejected',
          code: 'MAP_MISMATCH',
          events: [],
          revealed: [],
          effects: [],
          hero: null,
        });
      }
      expect(await heldState(userId, heroId)).toEqual(before);
      const journal = await kit.db
        .select()
        .from(commandJournal)
        .where(and(eq(commandJournal.heroId, heroId), eq(commandJournal.reason, 'MAP_MISMATCH')));
      expect(journal.map((row) => row.commandType).sort()).toEqual(
        samples.map(([type]) => type).sort(),
      );
      expect(journal.every((row) => row.result === 'rejected' && row.newRevision === null)).toBe(
        true,
      );
      expect(journal.flatMap((row) => row.events as unknown[])).toEqual([]);
    });

    it('REQ-2: still runs a command that names the map the hero stands on', async () => {
      const { userId, heroId } = await leftCamp();
      const target = await firstStepTarget(userId, heroId);
      const { mapId } = await heldState(userId, heroId);
      const stepped = await send(userId, heroId, 'WORLD_MOVE_TO', { target, expectedMapId: mapId });
      expect(stepped.result).toBe('applied');
      expect(stepped.hero).toMatchObject({ mapId, coordinates: target });
    });

    it('REQ-2: a schema without expectedMapId is refused before anything is read', async () => {
      const { userId, heroId } = await kit.newPlayer();
      await arrive(userId, heroId, 'camping');
      const revision = await progressRevision(userId, heroId);
      await expect(
        world.execute(userId, {
          commandId: randomUUID(),
          heroId,
          aggregate: 'progress',
          expectedRevision: revision,
          command: { type: 'WORLD_TICK', payload: { heroId } },
        }),
      ).rejects.toMatchObject({ code: 'INVALID_COMMAND' });
    });

    it('REQ-3: a repeated commandId returns the original result, without a map change in between', async () => {
      const { userId, heroId } = await kit.newPlayer();
      await arrive(userId, heroId, 'camping');
      const target = await firstStepTarget(userId, heroId);
      const { mapId, revision } = await heldState(userId, heroId);
      const commandId = randomUUID();
      const step = { target, expectedMapId: mapId };
      const first = await send(userId, heroId, 'WORLD_MOVE_TO', step, { revision, commandId });
      const again = await send(userId, heroId, 'WORLD_MOVE_TO', step, { revision, commandId });
      expect(first.result).toBe('applied');
      expect(again).toMatchObject({ result: 'applied', replayed: true, events: first.events });
      expect(again.code).toBeUndefined();
    });

    it('REQ-3: a repeated commandId returns the original result after the hero changed map', async () => {
      const { userId, heroId } = await kit.newPlayer();
      await arrive(userId, heroId, 'camping');
      const target = await firstStepTarget(userId, heroId);
      const { mapId, revision } = await heldState(userId, heroId);
      const commandId = randomUUID();
      const step = { target, expectedMapId: mapId };
      const first = await send(userId, heroId, 'WORLD_MOVE_TO', step, { revision, commandId });
      expect(first.result).toBe('applied');
      await arrive(userId, heroId, 'silesia');
      const moved = await heldState(userId, heroId);
      expect(moved.mapId).not.toBe(mapId);
      const again = await send(userId, heroId, 'WORLD_MOVE_TO', step, { revision, commandId });
      expect(again).toMatchObject({ result: 'applied', replayed: true, events: first.events });
      expect(again.code).toBeUndefined();
      expect(await heldState(userId, heroId)).toEqual(moved);
    });

    it('REQ-3: a repeated refused commandId stays refused with MAP_MISMATCH, also back on that map', async () => {
      const { userId, heroId, target, camp } = await leftCamp();
      const revision = await progressRevision(userId, heroId);
      const commandId = randomUUID();
      const step = { target, expectedMapId: camp };
      const first = await send(userId, heroId, 'WORLD_MOVE_TO', step, { revision, commandId });
      expect(first).toMatchObject({ result: 'rejected', code: 'MAP_MISMATCH' });
      const again = await send(userId, heroId, 'WORLD_MOVE_TO', step, { revision, commandId });
      expect(again).toMatchObject({ result: 'rejected', code: 'MAP_MISMATCH', replayed: true });
      await arrive(userId, heroId, 'camping');
      const back = await heldState(userId, heroId);
      expect(back.mapId).toBe(camp);
      const later = await send(userId, heroId, 'WORLD_MOVE_TO', step, { revision, commandId });
      expect(later).toMatchObject({ result: 'rejected', code: 'MAP_MISMATCH', replayed: true });
      expect(await heldState(userId, heroId)).toEqual(back);
    });
  });

  it.skip('gives the loot of a finished action to the inventory, by the server clock, once', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await enter(userId, heroId, 'camping');
    const { spot } = await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.HEALTH_BOTTLE);
    const started = await send(userId, heroId, 'WORLD_ACTION', {
      coordinates: spot,
      actionType: EHexActionTypeForTests.TAKE,
      toolKey: HEXOBJECT_KEYS.HAND,
    });
    expect(started.result).toBe('applied');

    const far = await send(userId, heroId, 'WORLD_ACTION', {
      coordinates: { columnIndex: 0, rowIndex: 0 },
      actionType: EHexActionTypeForTests.TAKE,
      toolKey: HEXOBJECT_KEYS.HAND,
    });
    expect(far).toMatchObject({ result: 'rejected' });

    let held = 0;
    for (let i = 0; i < 40 && held === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      const ticked = await send(userId, heroId, 'WORLD_TICK', {});
      const inventory = (ticked.aggregates.inventory?.state ?? undefined) as
        InventoryState | undefined;
      held = inventory
        ? [...inventory.bag, ...Object.values(inventory.equip)].filter(
            (cell) => cell?.key === HEXOBJECT_KEYS.HEALTH_BOTTLE,
          ).length
        : 0;
    }
    expect(held).toBe(1);
    const ledger = await kit.db
      .select()
      .from(itemLedger)
      .where(
        and(eq(itemLedger.heroId, heroId), eq(itemLedger.itemKey, HEXOBJECT_KEYS.HEALTH_BOTTLE)),
      );
    expect(ledger.map((row) => row.delta)).toEqual([1]);
    const journal = await kit.db
      .select()
      .from(commandJournal)
      .where(eq(commandJournal.heroId, heroId));
    expect(
      journal.some((row) => row.commandType === 'WORLD_ACTION' && row.result === 'applied'),
    ).toBe(true);
  });

  async function equipAxe(userId: string, heroId: string, durability?: number) {
    const current = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!;
    const inventory = structuredClone(current.state) as InventoryState;
    const token = testItemToken(heroId, 'world-axe', HEXOBJECT_KEYS.AXE)!;
    inventory.equip.weapon = {
      ...mintItem(inventory, HEXOBJECT_KEYS.AXE, 1),
      token: { ...token, ...(durability === undefined ? {} : { durability }) },
    };
    const result = await kit.service.execute(
      userId,
      envelope(heroId, 'DEV_SET_INVENTORY', { inventory }, current.revision),
    );
    expect(result.result).toBe('applied');
    return token.id;
  }

  it.skip('REQ-TOOL-WEAR-05: counts a tree cut toward the active quest and saves wear from the held axe', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await enter(userId, heroId, 'camping');
    await kit.db
      .update(heroAggregates)
      .set({
        state: sql`jsonb_set(state, '{quests,active}', '[{"questId":"woodcutter","progress":9,"state":"active"}]'::jsonb)`,
      })
      .where(and(eq(heroAggregates.heroId, heroId), eq(heroAggregates.kind, 'progress')));
    const { spot } = await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.TREE);
    const cut = {
      coordinates: spot,
      actionType: EHexActionTypeForTests.CUT,
      toolKey: HEXOBJECT_KEYS.AXE,
      client: {
        tool: {
          dragging: true,
          hover: spot,
          active: HEXOBJECT_KEYS.AXE,
        },
      },
    };
    const unheld = await send(userId, heroId, 'WORLD_ACTION', cut);
    expect(unheld).toMatchObject({ result: 'rejected', code: 'ACTION_REJECTED' });
    const tokenId = await equipAxe(userId, heroId);
    const started = await send(userId, heroId, 'WORLD_ACTION', cut);
    expect(started.result).toBe('applied');
    expect(started.events).toContainEqual({
      type: 'TOOL_WORN',
      payload: { tokenId, durability: 90 },
    });

    let ready = false;
    for (let i = 0; i < 40 && !ready; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      const ticked = await send(userId, heroId, 'WORLD_TICK', {});
      ready = ticked.events.some((event) => event.type === 'QUEST_READY');
    }
    expect(ready).toBe(true);
    const quests = (
      (await kit.service.snapshot(userId, heroId)).aggregates.progress!.state as {
        quests: { active: unknown[] };
      }
    ).quests;
    expect(quests.active).toEqual([{ questId: 'woodcutter', progress: 10, state: 'ready' }]);
  }, 20000);

  async function setHealth(userId: string, heroId: string, current: number) {
    const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    await kit.service.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: progress.revision,
      command: { type: 'DEV_SET_HEALTH', payload: { heroId, current } },
    });
  }

  it('raises the stored maximum when a shield is put in the hand, and keeps a full hero full', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const before = (await kit.service.snapshot(userId, heroId)).aggregates;
    const inventory = structuredClone(before.inventory!.state) as {
      equip: Record<string, unknown>;
      idSeq: number;
    };
    inventory.equip.shield = {
      id: `${heroId}:0`,
      key: HEXOBJECT_KEYS.SHIELD,
      type: 'equipment',
      amount: 1,
    };
    inventory.idSeq = 1;
    const result = await kit.service.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'inventory',
      expectedRevision: before.inventory!.revision,
      command: {
        type: 'DEV_SET_INVENTORY',
        payload: { heroId, revision: before.inventory!.revision, inventory },
      },
    });
    expect(result.result).toBe('applied');
    const after = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    expect((after.state as { health: unknown }).health).toEqual({ current: 4, bonus: 1, debt: 0 });
    expect(after.revision).toBeGreaterThan(before.progress!.revision);
  });

  it.skip('answers an action with the effects the client replays, and a refusal with none', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await enter(userId, heroId, 'camping');
    const { spot } = await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.FIREPLACE);
    const hint = { tool: { dragging: true, hover: spot, active: HEXOBJECT_KEYS.HAND } };
    await setHealth(userId, heroId, 1);
    const started = await send(userId, heroId, 'WORLD_ACTION', {
      coordinates: spot,
      actionType: EHexActionTypeForTests.USE,
      toolKey: HEXOBJECT_KEYS.HAND,
      client: hint,
    });
    expect(started.result).toBe('applied');
    expect(started.effects).toHaveLength(1);
    expect(started.effects[0]).toMatchObject({ kind: 'lockTool', coordinates: spot });
    expect(typeof (started.effects[0] as { endsAt: number }).endsAt).toBe('number');

    const refused = await send(userId, heroId, 'WORLD_ACTION', {
      coordinates: { columnIndex: 0, rowIndex: 0 },
      actionType: EHexActionTypeForTests.USE,
      toolKey: HEXOBJECT_KEYS.HAND,
      client: hint,
    });
    expect(refused).toMatchObject({ result: 'rejected', effects: [] });

    await setHealth(userId, heroId, 3);
    const full = await send(userId, heroId, 'WORLD_ACTION', {
      coordinates: spot,
      actionType: EHexActionTypeForTests.USE,
      toolKey: HEXOBJECT_KEYS.HAND,
      client: hint,
    });
    expect(full).toMatchObject({ result: 'rejected', effects: [] });
  });

  it.skip('REQ-TOOL-WEAR-06: journals a refused break once and the axe stays broken after returning to camp', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await world.ensure(userId, heroId, 'camping');
    await arrive(userId, heroId, 'silesia');
    await equipForPortal(userId, heroId);
    const tokenId = await equipAxe(userId, heroId, 10);
    const { spot } = await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.TREE);
    const cut = (coordinates: IHexCoordinates) => ({
      coordinates,
      actionType: EHexActionTypeForTests.CUT,
      toolKey: HEXOBJECT_KEYS.AXE,
      client: {
        tool: {
          dragging: true,
          hover: coordinates,
          active: HEXOBJECT_KEYS.AXE,
        },
      },
    });
    const commandId = randomUUID();
    const refused = await send(userId, heroId, 'WORLD_ACTION', cut(spot), { commandId });
    expect(refused).toMatchObject({ result: 'rejected', code: 'ACTION_REJECTED' });
    expect(refused.effects.map((effect) => effect.kind)).toEqual([
      'consumeDurability',
      'setActiveTool',
    ]);
    expect(refused.events).toContainEqual({
      type: 'TOOL_WORN',
      payload: { tokenId, durability: 0 },
    });
    const replay = await send(userId, heroId, 'WORLD_ACTION', cut(spot), { commandId });
    expect(replay).toMatchObject({
      result: 'rejected',
      replayed: true,
      events: refused.events,
      aggregates: { inventory: refused.aggregates.inventory },
    });

    const target = await firstStepTarget(userId, heroId);
    const opened = await send(userId, heroId, 'WORLD_PORTAL_OPEN', { target });
    expect(opened.result).toBe('applied');
    const camp = await send(userId, heroId, 'WORLD_PORTAL_ENTER', {});
    expect(camp).toMatchObject({ result: 'applied', hero: { locationKey: 'camping' } });

    const reloaded = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!
      .state as InventoryState;
    expect(reloaded.equip.weapon?.token).toMatchObject({ id: tokenId, durability: 0 });
    const campTree = await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.TREE);
    const stillBroken = await send(userId, heroId, 'WORLD_ACTION', cut(campTree.spot));
    expect(stillBroken).toMatchObject({
      result: 'rejected',
      code: 'ACTION_REJECTED',
      events: [{ type: 'HEX_ACTION_START_REJECTED', payload: { message: 'Tool is broken!' } }],
    });
  });

  it.skip('REQ-TOOL-WEAR-11: accepts a HAND action once the active axe is in the bag', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await enter(userId, heroId, 'camping');
    await equipAxe(userId, heroId);
    const current = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!;
    const inventory = structuredClone(current.state) as InventoryState;
    inventory.bag[0] = inventory.equip.weapon;
    inventory.equip.weapon = null;
    const unequipped = await kit.service.execute(
      userId,
      envelope(heroId, 'DEV_SET_INVENTORY', { inventory }, current.revision),
    );
    expect(unequipped.result).toBe('applied');

    const { spot } = await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.HEALTH_BOTTLE);
    const taken = await send(userId, heroId, 'WORLD_ACTION', {
      coordinates: spot,
      actionType: EHexActionTypeForTests.TAKE,
      toolKey: HEXOBJECT_KEYS.HAND,
      client: { tool: { dragging: true, hover: spot, active: HEXOBJECT_KEYS.HAND } },
    });
    expect(taken.result).toBe('applied');
    expect(taken.events).toContainEqual(expect.objectContaining({ type: 'HEX_ACTION_STARTED' }));
  });

  it('refuses a client hint that carries anything else', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await enter(userId, heroId, 'camping');
    await expect(
      send(userId, heroId, 'WORLD_TICK', {
        client: {
          tool: { dragging: false, hover: null, active: null, extra: 1 },
        },
      }),
    ).rejects.toBeDefined();
  });

  async function presenceOf(userId: string, heroId: string) {
    return (await kit.service.snapshot(userId, heroId)).aggregates.progress!.state as {
      presence: { locationKey: string; mapId: string };
      knowledge: { current: number };
      trips: number;
      day?: GameDay;
    };
  }

  it.skip('walks through a gate on the server: the Will is charged, the presence moves and the map comes back @needs-tokens:drawn', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await arrive(userId, heroId, 'silesia');
    const { spot } = await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.CAVE_ENTRANCE);
    const travelled = await send(userId, heroId, 'WORLD_TRAVEL', {
      via: { kind: 'gate', coordinates: spot },
    });
    expect(travelled.result).toBe('applied');
    expect(travelled.travel?.locationKey).toBe('cave');
    const after = await presenceOf(userId, heroId);
    expect(after.presence).toMatchObject({ locationKey: 'cave' });
    expect(after.knowledge.current).toBe(48);
    expect(after.day).toMatchObject({ willSpent: 2, caveTrips: 1 });
    expect(travelled.hero).toMatchObject({ locationKey: 'cave' });
  });

  it('refuses to travel by a hex that is no gate, and from nowhere', async () => {
    const lost = await kit.newPlayer();
    expect(
      await send(lost.userId, lost.heroId, 'WORLD_TRAVEL', { via: { kind: 'exit' } }),
    ).toMatchObject({ result: 'rejected', code: 'NO_WORLD' });
    const { userId, heroId } = await kit.newPlayer();
    await arrive(userId, heroId, 'silesia');
    expect(
      await send(userId, heroId, 'WORLD_TRAVEL', {
        via: { kind: 'gate', coordinates: { columnIndex: 0, rowIndex: 0 } },
      }),
    ).toMatchObject({ result: 'rejected', code: 'NOT_A_GATE' });
    expect((await presenceOf(userId, heroId)).presence.locationKey).toBe('silesia');
  });

  it.skip('leaves a dungeon through its gate: the delve is free, its level is gone and no other is built @needs-tokens:drawn', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const first = await arrive(userId, heroId, 'cave');
    const oldMapId = first.hero!.mapId;
    const { spot } = await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.CAVE_EXIT);
    await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.GRAVE);
    const travelled = await send(userId, heroId, 'WORLD_TRAVEL', {
      via: { kind: 'gate', coordinates: spot },
    });
    expect(travelled.result).toBe('applied');
    expect(travelled.travel).not.toHaveProperty('refreshed');
    expect(travelled.touched?.map(({ locationKey }) => locationKey) ?? []).not.toContain('cave');
    expect(await world.ensure(userId, heroId, 'cave')).toBeNull();
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    expect(await readServerDocument(kit.db, expeditionId, `srv-world:${oldMapId}`)).toBeNull();
    const state = await presenceOf(userId, heroId);
    expect(state.presence.locationKey).toBe('silesia');
    const back = await send(userId, heroId, 'WORLD_TRAVEL', {
      via: { kind: 'gate', coordinates: { columnIndex: 0, rowIndex: 0 } },
    });
    expect(back.result).toBe('rejected');
  });

  async function equipForPortal(userId: string, heroId: string) {
    const snapshot = await kit.service.snapshot(userId, heroId);
    const inventoryRevision = snapshot.aggregates.inventory!.revision;
    await kit.service.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'inventory',
      expectedRevision: inventoryRevision,
      command: {
        type: 'DEV_GRANT_ITEM',
        payload: {
          heroId,
          revision: inventoryRevision,
          key: HEXOBJECT_KEYS.RETURN_SCROLL,
          amount: 2,
        },
      },
    });
    const progress = snapshot.aggregates.progress!;
    const knowledge = (progress.state as { knowledge: { revision: number } }).knowledge;
    await kit.service.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: progress.revision,
      command: {
        type: 'DEV_SET_KNOWLEDGE',
        payload: {
          heroId,
          revision: knowledge.revision,
          knowledge: { ...knowledge, skills: { a_crest: 1, a_teleport: 6 } },
        },
      },
    });
  }

  it.skip('opens a portal, walks it to the camp and back, and keeps both ends on the server @needs-tokens:portal', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await world.ensure(userId, heroId, 'camping');
    await arrive(userId, heroId, 'silesia');
    await equipForPortal(userId, heroId);
    const before = (await presenceOf(userId, heroId)).presence;
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const held = await readStoredWorld(kit.db, expeditionId, before.mapId);
    const target = getHexNeighbors(held.heroCoordinates!).find((hex) => {
      const tile = held.map.cells.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return (
        !!tile && tile.terrain === 'ground' && tokenIdOn(held.map, tile) === null && !tile.exit
      );
    })!;

    const far = await send(userId, heroId, 'WORLD_PORTAL_OPEN', {
      target: { columnIndex: 250, rowIndex: 250 },
    });
    expect(far.result).toBe('rejected');

    const opened = await send(userId, heroId, 'WORLD_PORTAL_OPEN', { target });
    expect(opened).toMatchObject({ result: 'applied' });
    expect(opened.revealed).toEqual([]);
    const inventoryAfter = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!;
    expect(JSON.stringify(inventoryAfter.state)).toContain(HEXOBJECT_KEYS.RETURN_SCROLL);

    const there = await send(userId, heroId, 'WORLD_PORTAL_ENTER', {});
    expect(there.result).toBe('applied');
    expect(there.travel?.locationKey).toBe('camping');
    expect((await presenceOf(userId, heroId)).presence.locationKey).toBe('camping');

    const back = await send(userId, heroId, 'WORLD_PORTAL_ENTER', {});
    expect(back.result).toBe('applied');
    expect((await presenceOf(userId, heroId)).presence.mapId).toBe(before.mapId);
    const closedAgain = await send(userId, heroId, 'WORLD_PORTAL_CLOSE', {});
    expect(closedAgain).toMatchObject({ result: 'rejected', code: 'NO_PORTAL' });
  });

  it('STATIC-BOARD:state stores a played static board as player state and serves the same board after a reload', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await arrive(userId, heroId, 'silesia');
    const target = await firstStepTarget(userId, heroId);
    expect((await send(userId, heroId, 'WORLD_MOVE_TO', { target })).result).toBe('applied');
    const served = (await world.ensure(userId, heroId, 'silesia')) as {
      boardId: string;
      descriptor: { drawingHash: string };
    };
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const mapId = (await readWorldIndex(kit.db, expeditionId)).surface.silesia!;
    const docKey = `srv-world:${mapId}`;
    const text = (await readServerDocument(kit.db, expeditionId, docKey))!;
    const stored = JSON.parse(text) as {
      board: { schemaVersion: string };
    };
    expect(stored).toMatchObject({ format: 'static-board-cells-v2', locationKey: 'silesia' });
    expect(stored).not.toHaveProperty('map');
    expect(stored).not.toHaveProperty('contentVersion');
    expect(stored.board.schemaVersion).toBe(served.descriptor.drawingHash);
    expect(stored.board).not.toHaveProperty('tokens');

    expect(await world.ensure(userId, heroId, 'silesia')).toEqual(served);
    const full = serializeWorld(deserializeWorld(stored));
    await kit.db.transaction((tx) =>
      writeServerDocument(tx, expeditionId, docKey, JSON.stringify(full)),
    );
    await expect(world.ensure(userId, heroId, 'silesia')).rejects.toMatchObject({
      code: 'SAVE_FORMAT_UNSUPPORTED',
    });
  });

  it('builds a location on request without moving the hero, and keeps it', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const a = (await world.ensure(userId, heroId, 'silesia')) as { boardId: string };
    const b = (await world.ensure(userId, heroId, 'silesia')) as { boardId: string };
    expect(b.boardId).toBe(a.boardId);
    const presence = (await kit.service.snapshot(userId, heroId)).aggregates.progress!.state as {
      presence: unknown;
    };
    expect(presence.presence).toBeNull();
    await expect(world.ensure(randomUUID(), heroId, 'silesia')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
  });

  it('REQ-BOARD-012 serves a board saved under an older drawing from the newer drawing, on the same map', async () => {
    type Served = {
      boardId: string;
      descriptor: { drawingHash?: string };
      cells: { mapConnector?: string }[];
    };
    const exitsOn = (served: Served) => served.cells.filter((cell) => cell.mapConnector).length;
    const { userId, heroId } = await kit.newPlayer();
    await arrive(userId, heroId, 'silesia');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const mapId = (await readWorldIndex(kit.db, expeditionId)).surface.silesia!;
    const standing = (await readStoredWorld(kit.db, expeditionId, mapId)).heroCoordinates;
    const docKey = `srv-world:${mapId}`;
    const kept = (await world.ensure(userId, heroId, 'silesia')) as Served;
    expect(kept.boardId).toBe(mapId);
    const currentHash = kept.descriptor.drawingHash;
    const drawnExits = exitsOn(kept);
    expect(drawnExits).toBeGreaterThan(0);

    const saved = JSON.parse((await readServerDocument(kit.db, expeditionId, docKey))!) as {
      board: { schemaVersion: string };
    };
    saved.board.schemaVersion = 'drawn-before';
    await kit.db.transaction((tx) =>
      writeServerDocument(tx, expeditionId, docKey, JSON.stringify(saved)),
    );

    const redrawn = (await world.ensure(userId, heroId, 'silesia')) as Served;
    expect(redrawn.boardId).toBe(mapId);
    expect(redrawn.descriptor.drawingHash).toBe(currentHash);
    expect(exitsOn(redrawn)).toBe(drawnExits);
    const held = await readStoredWorld(kit.db, expeditionId, mapId);
    expect(held.heroCoordinates).toEqual(standing);
  });

  it('refuses unknown fields and other accounts', async () => {
    const mine = await kit.newPlayer();
    const other = await kit.newPlayer();
    await expect(
      send(mine.userId, mine.heroId, 'WORLD_ENTER', { locationKey: 'silesia', extra: 1 }),
    ).rejects.toMatchObject({ code: 'INVALID_COMMAND' });
    await expect(
      send(other.userId, mine.heroId, 'WORLD_ENTER', { locationKey: 'silesia' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      send(mine.userId, mine.heroId, 'WORLD_ENTER', { locationKey: 'mars' }),
    ).rejects.toMatchObject({ code: 'INVALID_COMMAND' });
  });

  it('refuses to enter another location while the hero stands somewhere, and charges nothing', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await enter(userId, heroId, 'camping');
    const before = await presenceOf(userId, heroId);

    const jumped = await enter(userId, heroId, 'cave');

    expect(jumped.result).toBe('rejected');
    expect(jumped.code).toBe('HERO_ELSEWHERE');
    const after = await presenceOf(userId, heroId);
    expect(after.presence).toEqual(before.presence);
    expect(after.knowledge.current).toBe(before.knowledge.current);
    expect(after.trips).toBe(before.trips);
    expect((await enter(userId, heroId, 'camping')).result).toBe('applied');
  });

  it('lets a new hero with no place yet enter only the camp', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const jumped = await enter(userId, heroId, 'cave');
    expect(jumped).toMatchObject({ result: 'rejected', code: 'HERO_ELSEWHERE' });
    expect((await presenceOf(userId, heroId)).presence).toBeNull();
    expect((await enter(userId, heroId, 'camping')).result).toBe('applied');
    expect((await presenceOf(userId, heroId)).presence).toMatchObject({ locationKey: 'camping' });
  });

  it('moves the hero to another location with the relocate fixture only when the e2e flag is on', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await enter(userId, heroId, 'camping');
    delete process.env.HEXOFLAT_E2E_FIXTURES;
    await expect(
      world.relocateFixture(userId, heroId, { locationKey: 'cave' }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    process.env.HEXOFLAT_E2E_FIXTURES = '1';
    try {
      await expect(
        world.relocateFixture(userId, heroId, { locationKey: 'mars' }),
      ).rejects.toMatchObject({ code: 'INVALID_COMMAND' });
      const moved = (await world.relocateFixture(userId, heroId, { locationKey: 'cave' })) as {
        hero: { locationKey: string; mapId: string };
      };
      expect(moved.hero.locationKey).toBe('cave');
      const after = await presenceOf(userId, heroId);
      expect(after.presence).toMatchObject({ locationKey: 'cave', mapId: moved.hero.mapId });
      expect((await enter(userId, heroId, 'cave')).result).toBe('applied');
    } finally {
      delete process.env.HEXOFLAT_E2E_FIXTURES;
    }
  });

  it.skip('hides the members and the loot of an unscouted squad in every map the client gets @needs-tokens:squads', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await arrive(userId, heroId, 'cave');
    await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.SKELETON_PACK);
    const ensured = JSON.stringify(await world.ensure(userId, heroId, 'cave'));
    expect(ensured).not.toContain('"loot":"sword"');
    expect(ensured).not.toContain('skeleton-pack');
    const snap = JSON.stringify(await world.snapshot(userId, heroId));
    expect(snap).not.toContain('"loot":"sword"');
  });

  it('does not deadlock when world commands and inventory commands race on one hero', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await enter(userId, heroId, 'camping');
    const results = await Promise.allSettled(
      Array.from({ length: 40 }, async (_, i) => {
        if (i % 2 === 0) {
          return send(userId, heroId, 'WORLD_TICK', {}, { revision: undefined });
        }
        const revision = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!
          .revision;
        return kit.service.execute(userId, envelope(heroId, 'SORT_STASH', {}, revision));
      }),
    );
    const failures = results.flatMap((entry) =>
      entry.status === 'rejected' ? [String((entry.reason as Error).message ?? entry.reason)] : [],
    );
    expect(failures.filter((message) => /deadlock/i.test(message))).toEqual([]);
  });
});
