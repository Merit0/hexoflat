import { battleStepsOf } from './world-test-support';
import { readWorldIndex } from './world-index';
import { projectBattleForViewer } from '@hexoflat/engine/battle/projection';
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
import { axialToOffset, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { commandJournal, expeditionBlobs, heroAggregates, itemLedger } from '../db/schema';
import {
  ensureExpedition,
  patchBlobs,
  loadBlobs,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { createTestKit, envelope, type TestKit } from '../player/player-test-kit';
import { deleteWorldDocuments, saveWorldDocument } from './world-documents';
import * as worldDocuments from './world-documents';
import { readStoredWorld, storeHeroOn } from './world-test-support';
import { WorldService, worldResponseSchema, type WorldResponse } from './world.service';
import {
  savedBeforeBoardField,
  savedBeforeFrameCoordinates,
} from '@hexoflat/engine/battle/legacy-battle-test-setup';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { clientWorldSnapshotSchema } from '@hexoflat/engine/world/server-world';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { battleBoardMapId } from '@hexoflat/engine/battle/battle-field';
import { parseBoardRows } from '@hexoflat/engine/boards/board-rows';
import { resolveStaticDrawingCell } from '@hexoflat/engine/boards/build-static-board';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { SILESIA_BOARD } from '@hexoflat/engine/content/boards/static/silesia';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { participantsOf, setHp, positionOf } from '@hexoflat/engine/battle/participants';
import { tokenAtHex, tokenIdOn, tokenOn } from '@hexoflat/engine/world/token-commands';
import { ACTION_STARTERS } from '@hexoflat/engine/registry/action-starters-registry';
import { FinishPendingActionsFeature } from '@hexoflat/engine/features/resource-features/finish-pending-actions-feature';

interface ActiveBattle {
  activeId: string;
  creatures: { id: string; side: string }[];
}

function enemyActive(battle: ActiveBattle): boolean {
  return battle.creatures.find(({ id }) => id === battle.activeId)?.side === 'enemies';
}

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
    const loaded = deserializeWorld(JSON.parse(raw!), 0);
    const spot = getHexNeighbors(loaded.heroCoordinates!).find((hex) => {
      const tile = loaded.map.tiles.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return !!tile && tokenIdOn(loaded.map, tile) === null && tile.terrain === 'ground';
    })!;
    const tile = loaded.map.tiles.find(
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
      0,
    );
    return getHexNeighbors(loaded.heroCoordinates!).find((hex) => {
      const tile = loaded.map.tiles.find(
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
    const tile = held.map.tileAt(proofStep)!;
    tile.terrain = 'water';
    tile.isRevealed = true;
    await storeHeroOn(kit.db, player, held, proofStart);

    const moved = await knowledgeStep(player.userId, player.heroId, proofStep);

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
    expect(moved.events.find(({ type }) => type === 'AMBUSH')?.payload).toMatchObject({
      battleId: expect.any(String) as unknown,
    });
    expect(await world.snapshot(player.userId, player.heroId)).toMatchObject({
      heroCoordinates: proofStep,
      reach: [],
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
    for (const tile of held.map.tiles) tile.isRevealed = true;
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
    const hidden = held.map.tiles.find(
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
      const cell = destination.map.tiles.find((tile) => !tile.isRevealed)!;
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
    const { coordinates: spot } = held.map.tiles.find(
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
    held.map.tiles.find((tile) => coordinateKey(tile.coordinates) === coordinateKey(target))!.exit =
      'N';
    await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));

    const result = await send(userId, heroId, 'WORLD_MOVE_TO', { target });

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
    for (const tile of held.map.tiles) tile.isRevealed = true;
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
      ['WORLD_PORTAL_FLEE', { battleId: 'battle-1', closedUntilDay: 2 }],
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

  it.skip('walks through a gate on the server: the Will is charged, the presence moves and the map comes back', async () => {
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

  it.skip('leaves a dungeon through its gate: the delve is free, its level is gone and no other is built', async () => {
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
      const tile = held.map.tiles.find(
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

  it.skip('STATIC-BOARD:state stores a played static board as player state and serves the same board after a reload', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await arrive(userId, heroId, 'silesia');
    const target = await firstStepTarget(userId, heroId);
    expect((await send(userId, heroId, 'WORLD_MOVE_TO', { target })).result).toBe('applied');
    const previous = process.env.HEXOFLAT_E2E_FIXTURES;
    process.env.HEXOFLAT_E2E_FIXTURES = '1';
    try {
      await world.worldFixture(userId, heroId, {
        kind: 'place-hexobject',
        key: HEXOBJECT_KEYS.COINS,
      });
      await world.worldFixture(userId, heroId, {
        kind: 'place-hexobject',
        key: HEXOBJECT_KEYS.HEALTH_BOTTLE,
      });
    } finally {
      if (previous === undefined) delete process.env.HEXOFLAT_E2E_FIXTURES;
      else process.env.HEXOFLAT_E2E_FIXTURES = previous;
    }
    const served = (await world.ensure(userId, heroId, 'silesia')) as {
      boardId: string;
      descriptor: { drawingHash: string };
    };
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const mapId = (await readWorldIndex(kit.db, expeditionId)).surface.silesia!;
    const docKey = `srv-world:${mapId}`;
    const text = (await readServerDocument(kit.db, expeditionId, docKey))!;
    const stored = JSON.parse(text) as {
      board: { schemaVersion: string; tokens: { id: string; drawn?: string }[] };
    };
    expect(stored).toMatchObject({ format: 'static-board-cells', locationKey: 'silesia' });
    expect(stored).not.toHaveProperty('map');
    expect(stored).not.toHaveProperty('contentVersion');
    expect(stored.board.schemaVersion).toBe(served.descriptor.drawingHash);
    const added = stored.board.tokens.filter((token) => token.drawn === undefined);
    expect(added.map(({ id }) => id).sort()).toEqual(['silesia:t1', 'silesia:t2']);

    expect(await world.ensure(userId, heroId, 'silesia')).toEqual(served);
    const full = serializeWorld(deserializeWorld(stored, 0));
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

  it.skip('REQ-BOARD-012 serves a board saved under an older drawing from the newer drawing, on the same map', async () => {
    type Served = {
      boardId: string;
      descriptor: { drawingHash?: string };
      cells: { mapConnector?: string }[];
    };
    const exitsOn = (served: Served) => served.cells.filter((cell) => cell.mapConnector).length;
    const { userId, heroId } = await kit.newPlayer();
    await arrive(userId, heroId, 'silesia');
    const { expeditionId, mapId } = await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.COINS);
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
    expect(
      held.map.tiles.some((tile) => tokenOn(held.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.COINS),
    ).toBe(true);
  });

  it.skip('adds the trader stall and Training Grounds to a camp saved before them, on the same map', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await world.ensure(userId, heroId, 'camping');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const mapId = (await readWorldIndex(kit.db, expeditionId)).surface.camping!;
    const docKey = `srv-world:${mapId}`;
    const old = JSON.parse((await readServerDocument(kit.db, expeditionId, docKey))!) as {
      board: { schemaVersion: string };
    };
    old.board.schemaVersion = 'drawn-before-the-shop';
    await kit.db.transaction((tx) =>
      writeServerDocument(tx, expeditionId, docKey, JSON.stringify(old)),
    );

    type Tile = {
      coordinates: { columnIndex: number; rowIndex: number };
      hexobject: { hexobjectKey: string } | null;
    };
    const where = (tiles: Tile[], key: string) =>
      tiles.filter((tile) => tile.hexobject?.hexobjectKey === key).map((tile) => tile.coordinates);
    expect(await world.ensure(userId, heroId, 'camping')).toMatchObject({ boardId: mapId });
    const entered = await enter(userId, heroId, 'camping');
    expect(entered.hero!.mapId).toBe(mapId);
    const saved = serializeWorld(
      deserializeWorld(JSON.parse((await readServerDocument(kit.db, expeditionId, docKey))!), 0),
    ) as unknown as { map: { tiles: Tile[] } };
    expect(where(saved.map.tiles, HEXOBJECT_KEYS.TRADER_STALL)).toEqual([
      { columnIndex: 10, rowIndex: 9 },
    ]);
    expect(where(saved.map.tiles, contentKey('training-grounds'))).toEqual([
      { columnIndex: 10, rowIndex: 5 },
    ]);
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

  async function openBattle() {
    const { userId, heroId } = await kit.newPlayer();
    await kit.service.grantItem(userId, heroId, HEXOBJECT_KEYS.SWORD, 1, 'dev');
    await arrive(userId, heroId, 'cave');
    const { spot, expeditionId, mapId } = await placeBesideHero(
      userId,
      heroId,
      HEXOBJECT_KEYS.SKELETON_PACK,
    );
    const attack = await send(userId, heroId, 'WORLD_ACTION', {
      coordinates: spot,
      actionType: EHexActionTypeForTests.ATTACK,
      toolKey: HEXOBJECT_KEYS.HAND,
    });
    expect(attack.result).toBe('applied');
    const start = await send(userId, heroId, 'WORLD_BATTLE', { kind: 'start' });
    return { userId, heroId, expeditionId, mapId, attack, start };
  }

  const storedWorld = (expeditionId: string, mapId: string) =>
    readStoredWorld(kit.db, expeditionId, mapId);

  it.each(['victory', 'defeat'] as const)(
    'REQ-MOVE-44 closing a battle after %s returns reach from the hero position',
    async (outcome) => {
      const { player, held } = await reachProof();
      const { userId, heroId } = player;
      const key = contentKey('archer-watch');
      await storeHeroOn(kit.db, player, held, proofStart);
      const loadWorldDocument = worldDocuments.loadWorldDocument;
      using watcher = vi.spyOn(worldDocuments, 'loadWorldDocument');
      watcher.mockImplementation(async (tx, input) => {
        const loaded = await loadWorldDocument(tx, input);
        if (loaded?.mapId === held.mapId) {
          testGame().load(loaded);
          putTestToken(
            loaded.map,
            loaded.map.tileAt(proofHidden)!,
            HexObjectFactory.create(fixtureTokenId(key, proofHidden), key),
          );
        }
        return loaded;
      });
      const moved = await send(userId, heroId, 'WORLD_MOVE_TO', { target: proofStep });
      expect(moved).toMatchObject({ result: 'applied', engagement: { ambush: true } });
      const start = await send(userId, heroId, 'WORLD_BATTLE', { kind: 'start' });
      expect(start.result, start.code).toBe('applied');
      expect(start.reach).toEqual([]);
      expect(await world.snapshot(userId, heroId)).toMatchObject({ reach: [] });
      vi.stubEnv('HEXOFLAT_E2E_FIXTURES', '1');
      try {
        await world.battleFixture(userId, heroId, { kind: 'finish', outcome });
      } finally {
        vi.unstubAllEnvs();
      }

      const command = { kind: 'close' };
      const request = { commandId: randomUUID() };
      const closed = await send(userId, heroId, 'WORLD_BATTLE', command, request);
      watcher.mockRestore();

      expect(closed.result).toBe('applied');
      expect(closed.travel?.locationKey).toBe(outcome === 'defeat' ? 'camping' : undefined);
      expect(closed.reach).toContainEqual(
        expect.objectContaining({ steps: 1, via: closed.hero?.coordinates }),
      );
      expect(await world.snapshot(userId, heroId)).toMatchObject({ reach: closed.reach });
      const replay = await send(userId, heroId, 'WORLD_BATTLE', command, request);
      expect(replay).toMatchObject({ replayed: true, reach: closed.reach });
    },
  );

  it.skip('starts a battle on the server and never sends its secrets to the client @needs-tokens:squads', async () => {
    const { start, expeditionId, mapId } = await openBattle();
    expect(start.result).toBe('applied');
    expect(start.steps).toHaveLength(1);
    expect(battleStepsOf(start)[0].battle).toMatchObject({ viewer: 'heroes' });
    const text = JSON.stringify(start);
    for (const secret of ['"seed"', '"taskHistory"', '"wounds"', '"turnClockMs"']) {
      expect(text).not.toContain(secret);
    }
    const held = await storedWorld(expeditionId, mapId);
    expect(held.battle).not.toBeNull();
    expect(held.battle!.seed.length).toBeGreaterThan(0);
  });

  it.skip('REQ-BT-15 reloads a separate BATTLE document and shows the old projection @needs-tokens:squads', async () => {
    const { userId, heroId, start, expeditionId, mapId } = await openBattle();
    const held = await storedWorld(expeditionId, mapId);
    const boardId = held.battle!.boardId;
    const source: unknown = JSON.parse(
      (await readServerDocument(kit.db, expeditionId, `srv-world:${mapId}`))!,
    );
    const record = JSON.parse((await readServerDocument(kit.db, expeditionId, boardId))!) as {
      owner: string;
      boardId: string;
      sourceMapId: string;
      state: unknown;
      board: { actors: { layer: string; state: { id: string } }[] };
    };
    expect(source).toHaveProperty('battle', { boardId });
    expect(record).toMatchObject({
      owner: 'BATTLE',
      boardId,
      sourceMapId: mapId,
      state: { boardId },
    });
    expect(record.board.actors.find(({ state }) => state.id === heroId)?.layer).toBe('ACTOR');
    expect(held.battle).not.toHaveProperty('field');
    expect(held.battle).not.toHaveProperty('creatures');
    const snap = (await world.snapshot(userId, heroId)) as {
      battle: unknown;
      battleView: { activeId: string; viewer: string } | null;
      serverNowMs: number;
    };
    expect(snap.battle).toBeNull();
    expect(snap.battleView?.viewer).toBe('heroes');
    expect(snap.battleView).not.toHaveProperty('boardId');
    expect(snap.battleView).toHaveProperty('field');
    expect(snap.battleView).toHaveProperty('creatures');
    expect(snap.battleView?.activeId).toBe(battleStepsOf(start)[0].battle!.activeId);
    expect(snap.serverNowMs).toBeGreaterThan(0);
    expect(JSON.stringify(snap)).not.toContain(held.battle!.seed);
  });

  it.skip('REQ-BT-03 battle start and a reload mid-battle serve the same placement the server stored @needs-tokens:squads', async () => {
    const { userId, heroId, start, expeditionId, mapId } = await openBattle();
    const started = battleStepsOf(start)[0].battle!;
    const held = await storedWorld(expeditionId, mapId);
    expect(held.battle!.placement).toMatchObject({ biome: 'crypt', ambush: false });
    expect(started.placement).toEqual({ biome: held.battle!.placement!.biome });
    const placed = ({ id, pos }: { id: string; pos: IHexCoordinates }) => ({ id, pos });
    expect(started.creatures.map(placed)).toEqual(
      participantsOf(held.battle!).map((c) =>
        placed({ id: c.id, pos: positionOf(held.battle!, c) }),
      ),
    );
    if (started.activeId === heroId) {
      const turned = await send(userId, heroId, 'WORLD_BATTLE', {
        kind: 'hero',
        action: { kind: 'end-turn' },
      });
      expect(turned.result).toBe('applied');
      expect(battleStepsOf(turned).every(({ battle }) => battle?.placement)).toBe(true);
    }
    const snap = (await world.snapshot(userId, heroId)) as {
      battleView: { placement?: unknown; round: number; turnIndex: number };
    };
    expect(snap.battleView.placement).toEqual(started.placement);
    const again = (await world.snapshot(userId, heroId)) as typeof snap;
    expect(again.battleView.placement).toEqual(started.placement);
  });

  it.skip('REQ-BT-04 the battle replies and the reload send no squad data beyond the battle view @needs-tokens:squads', async () => {
    const { userId, heroId, attack, start } = await openBattle();
    const allowlisted = ['ambush', 'heroAt', 'heroIds', 'startItems'];
    const snap = (await world.snapshot(userId, heroId)) as {
      engagement: object;
      battleView: { placement: object };
    };
    for (const engagement of [attack.engagement, start.engagement, snap.engagement]) {
      expect(Object.keys(engagement as object).sort()).toEqual(allowlisted);
    }
    expect(battleStepsOf(start)[0].battle!.placement).toEqual({ biome: 'crypt' });
    expect(snap.battleView.placement).toEqual({ biome: 'crypt' });
    const battleParts = [attack.engagement, start.engagement, start.steps, snap.engagement, snap];
    for (const part of battleParts.map((value) => JSON.stringify(value))) {
      expect(part).not.toContain('"squads"');
    }
    for (const part of [start.steps, snap.battleView].map((value) => JSON.stringify(value))) {
      for (const key of ['"members"', '"creature"', '"seed"', '"direction"', '"ambush"'])
        expect(part).not.toContain(key);
    }
  });

  it.skip.each([
    ['REQ-BT-07', savedBeforeFrameCoordinates],
    ['REQ-BT-11', savedBeforeBoardField],
  ])('%s refuses an old world document with an embedded battle', async (_, legacyBattle) => {
    const { userId, heroId, expeditionId, mapId } = await openBattle();
    const current = await storedWorld(expeditionId, mapId);
    const saved = { ...serializeWorldDocument(current), battle: legacyBattle(current.battle!) };
    await kit.db.transaction((tx) =>
      writeServerDocument(tx, expeditionId, `srv-world:${mapId}`, JSON.stringify(saved)),
    );
    await expect(world.snapshot(userId, heroId)).rejects.toMatchObject({
      code: 'SAVE_FORMAT_UNSUPPORTED',
    });
  });

  it.skip('answers a repeated command from the journal and refuses a hero action in an enemy turn', async () => {
    const { userId, heroId } = await openBattle();
    let view = ((await world.snapshot(userId, heroId)) as { battleView: ActiveBattle }).battleView;
    for (let i = 0; i < 30 && !enemyActive(view); i += 1) {
      await send(userId, heroId, 'WORLD_BATTLE', {
        kind: 'hero',
        action: { kind: 'end-turn' },
      });
      view = ((await world.snapshot(userId, heroId)) as { battleView: ActiveBattle }).battleView;
    }
    const refused = await send(userId, heroId, 'WORLD_BATTLE', {
      kind: 'hero',
      action: { kind: 'end-turn' },
    });
    expect(refused).toMatchObject({ result: 'rejected', code: 'NOT_YOUR_TURN' });

    const commandId = randomUUID();
    const revision = await progressRevision(userId, heroId);
    const first = await send(
      userId,
      heroId,
      'WORLD_BATTLE',
      { kind: 'run-enemy-turn' },
      { commandId, revision },
    );
    expect(first.result).toBe('applied');
    const again = await send(
      userId,
      heroId,
      'WORLD_BATTLE',
      { kind: 'run-enemy-turn' },
      { commandId, revision },
    );
    expect(again.replayed).toBe(true);
    const later = (await world.snapshot(userId, heroId)) as {
      battleView: { activeId: string; round: number };
    };
    const once = battleStepsOf(first).at(-1)!.battle!;
    expect(later.battleView.round).toBeGreaterThanOrEqual(once.round);
  });

  it.skip('plays an overdue enemy turn exactly once when the player comes back', async () => {
    const { userId, heroId, expeditionId, mapId } = await openBattle();
    for (let i = 0; i < 30; i += 1) {
      const view = ((await world.snapshot(userId, heroId)) as { battleView: ActiveBattle })
        .battleView;
      if (enemyActive(view)) break;
      await send(userId, heroId, 'WORLD_BATTLE', { kind: 'hero', action: { kind: 'end-turn' } });
    }
    const held = await storedWorld(expeditionId, mapId);
    expect(enemyActive(projectBattleForViewer(held.battle!, 'heroes'))).toBe(true);
    held.battle!.turnClockMs = 1;
    await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));
    const before = await progressRevision(userId, heroId);
    const first = (await world.snapshot(userId, heroId)) as { serverNowMs: number };
    const played = await progressRevision(userId, heroId);
    expect(played).toBe(before + 1);
    const after = await storedWorld(expeditionId, mapId);
    expect(after.battle!.turnClockMs).toBeGreaterThanOrEqual(first.serverNowMs - 5_000);
    await world.snapshot(userId, heroId);
    expect(await progressRevision(userId, heroId)).toBe(played);
  });

  it.skip('keeps the inventory and the health away from the browser while a battle is open', async () => {
    const { userId, heroId } = await openBattle();
    const snapshot = await kit.service.snapshot(userId, heroId);
    const inventoryRevision = snapshot.aggregates.inventory!.revision;
    const sorted = await kit.service.execute(
      userId,
      envelope(heroId, 'SORT_STASH', {}, inventoryRevision),
    );
    expect(sorted).toMatchObject({ result: 'rejected', code: 'BATTLE_OPEN' });
    const health = await kit.service.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: snapshot.aggregates.progress!.revision,
      command: { type: 'DEV_SET_HEALTH', payload: { heroId, current: 3 } },
    });
    expect(health).toMatchObject({ result: 'rejected', code: 'BATTLE_OPEN' });
  });

  it.skip('refuses the world commands while a battle is open', async () => {
    const { userId, heroId } = await openBattle();
    const step = await send(userId, heroId, 'WORLD_MOVE_TO', {
      target: { columnIndex: 0, rowIndex: 0 },
    });
    expect(step).toMatchObject({ result: 'rejected', code: 'BATTLE_OPEN' });
  });

  it.skip('respawns the hero in the camp when a lost battle is closed and deletes the level of the closed delve', async () => {
    const { userId, heroId, expeditionId, mapId } = await openBattle();
    const held = await storedWorld(expeditionId, mapId);
    const battle = held.battle!;
    setHp(
      participantsOf(battle).find((c) => c.side === 'heroes')!,
      0,
    );
    battle.outcome = 'defeat';
    battle.phase = 'ended';
    await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));
    const closed = await send(userId, heroId, 'WORLD_BATTLE', { kind: 'close' });
    expect(closed.result).toBe('applied');
    expect(closed.travel?.locationKey).toBe('camping');
    expect(closed.travel).not.toHaveProperty('refreshed');
    expect(closed.events.map((event) => event.type)).toContain('HERO_RESPAWNED');
    const progress = closed.aggregates.progress!.state as {
      presence: { locationKey: string };
      health: { current: number };
    };
    expect(progress.presence.locationKey).toBe('camping');
    expect(progress.health.current).toBe(1);
    expect(await readServerDocument(kit.db, expeditionId, `srv-world:${mapId}`)).toBeNull();
    expect(await readServerDocument(kit.db, expeditionId, battleBoardMapId(battle.id))).toBeNull();
    expect(JSON.stringify(closed)).not.toContain(battle.seed);
  });

  it.skip('sends the hero home when he comes back to a lost battle he never left', async () => {
    const { userId, heroId, expeditionId, mapId } = await openBattle();
    const held = await storedWorld(expeditionId, mapId);
    setHp(
      participantsOf(held.battle!).find((c) => c.side === 'heroes')!,
      0,
    );
    held.battle!.outcome = 'defeat';
    held.battle!.phase = 'ended';
    await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));
    await world.settleDefeat(userId, heroId);
    const snapshot = (await world.snapshot(userId, heroId)) as {
      locationKey: string;
      battleView: unknown;
    };
    expect(snapshot.locationKey).toBe('camping');
    expect(snapshot.battleView).toBeNull();
    expect(await readServerDocument(kit.db, expeditionId, `srv-world:${mapId}`)).toBeNull();
    await world.settleDefeat(userId, heroId);
  });

  it.skip('leaves a battle that is still going alone when the player comes back', async () => {
    const { userId, heroId } = await openBattle();
    await world.settleDefeat(userId, heroId);
    const snapshot = (await world.snapshot(userId, heroId)) as {
      locationKey: string;
      battleView: unknown;
    };
    expect(snapshot.locationKey).toBe('cave');
    expect(snapshot.battleView).not.toBeNull();
  });

  it.skip('moves a battle with a fixture only when the e2e flag is on (REQ-B5-FIX-001)', async () => {
    const { userId, heroId, expeditionId, mapId } = await openBattle();
    delete process.env.HEXOFLAT_E2E_FIXTURES;
    await expect(
      world.battleFixture(userId, heroId, { kind: 'hero-turn', will: 9 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    process.env.HEXOFLAT_E2E_FIXTURES = '1';
    try {
      await expect(
        world.battleFixture(userId, heroId, { kind: 'hero-turn', will: 99 }),
      ).rejects.toMatchObject({ code: 'INVALID_COMMAND' });
      const view = (await world.battleFixture(userId, heroId, { kind: 'hero-turn', will: 9 })) as {
        battleView: { activeId: string; turnWill: number; viewer: string };
      };
      expect(view.battleView).toMatchObject({ viewer: 'heroes', turnWill: 9 });
      const held = await storedWorld(expeditionId, mapId);
      expect(held.battle!.activeId).toBe(view.battleView.activeId);
      expect(JSON.stringify(view)).not.toContain(held.battle!.seed);
    } finally {
      delete process.env.HEXOFLAT_E2E_FIXTURES;
    }
  });

  it.skip('sets the hero base crit override only through the e2e fixture and never shows it', async () => {
    const { userId, heroId, expeditionId, mapId } = await openBattle();
    expect((await storedWorld(expeditionId, mapId)).battle!.critOverride).toBeUndefined();
    delete process.env.HEXOFLAT_E2E_FIXTURES;
    await expect(
      world.battleFixture(userId, heroId, { kind: 'hero-base-crit', heroBaseCrit: 0 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await storedWorld(expeditionId, mapId)).battle!.critOverride).toBeUndefined();

    process.env.HEXOFLAT_E2E_FIXTURES = '1';
    try {
      const view = await world.battleFixture(userId, heroId, {
        kind: 'hero-base-crit',
        heroBaseCrit: 0,
      });
      expect(JSON.stringify(view)).not.toContain('critOverride');
      expect((await storedWorld(expeditionId, mapId)).battle!.critOverride).toEqual({
        heroBaseCrit: 0,
      });
      expect(JSON.stringify(await world.snapshot(userId, heroId))).not.toContain('critOverride');
    } finally {
      delete process.env.HEXOFLAT_E2E_FIXTURES;
    }
  });

  it.skip('places an object beside the hero with a world fixture only when the e2e flag is on', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await enter(userId, heroId, 'camping');
    delete process.env.HEXOFLAT_E2E_FIXTURES;
    await expect(
      world.worldFixture(userId, heroId, {
        kind: 'place-hexobject',
        key: HEXOBJECT_KEYS.HEALTH_BOTTLE,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    process.env.HEXOFLAT_E2E_FIXTURES = '1';
    try {
      await expect(
        world.worldFixture(userId, heroId, { kind: 'place-hexobject', key: 'nope' }),
      ).rejects.toMatchObject({ code: 'INVALID_COMMAND' });
      const placed = (await world.worldFixture(userId, heroId, {
        kind: 'place-hexobject',
        key: HEXOBJECT_KEYS.HEALTH_BOTTLE,
      })) as { coordinates: { columnIndex: number }; revealed: unknown[] };
      expect(placed.revealed).toEqual([]);
    } finally {
      process.env.HEXOFLAT_E2E_FIXTURES = '1';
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

  describe('a loot chest (REQ-LOOT-048…053)', () => {
    const willOf = (response: WorldResponse) =>
      (response.aggregates.progress!.state as { knowledge: { current: number } }).knowledge.current;

    const openAt = (
      userId: string,
      heroId: string,
      spot: { columnIndex: number; rowIndex: number },
      options: { revision?: number; commandId?: string } = {},
    ) =>
      send(
        userId,
        heroId,
        'WORLD_ACTION',
        {
          coordinates: spot,
          actionType: EHexActionTypeForTests.OPEN,
          toolKey: HEXOBJECT_KEYS.HAND,
        },
        options,
      );

    async function scene() {
      const { userId, heroId } = await kit.newPlayer();
      await arrive(userId, heroId, 'cave');
      const { spot } = await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.CHEST);
      return { userId, heroId, spot };
    }

    const viewOf = async (userId: string, heroId: string) =>
      (await world.snapshot(userId, heroId)) as {
        heroCoordinates: { columnIndex: number; rowIndex: number };
        cells: { coordinates: { columnIndex: number; rowIndex: number }; kind: string }[];
      };

    it.skip('REQ-LOOT-048: opens through the world command, charges the Will once and puts the hero on the chest hex', async () => {
      const { userId, heroId, spot } = await scene();
      const before = willOf(await send(userId, heroId, 'WORLD_TICK', {}));
      const opened = await openAt(userId, heroId, spot);
      expect(opened.result).toBe('applied');
      expect(opened.hero!.coordinates).toEqual(spot);
      expect(opened.events.filter((event) => event.type === 'CONTAINER_OPENED')).toHaveLength(1);
      expect(willOf(opened)).toBe(before - 2);
      const stored = await storedScene(userId, heroId);
      expect(tokenAtHex(stored.map, spot)?.hexobjectKey).toBe(HEXOBJECT_KEYS.CHEST_OPEN);
    });

    it.skip('REQ-LOOT-049: a reload returns the hero on the chest hex and the chest empty', async () => {
      const { userId, heroId, spot } = await scene();
      await openAt(userId, heroId, spot);
      const view = await viewOf(userId, heroId);
      expect(view.heroCoordinates).toEqual(spot);
      const tile = view.cells.find(
        (t) =>
          t.coordinates.columnIndex === spot.columnIndex &&
          t.coordinates.rowIndex === spot.rowIndex,
      );
      expect(tile).toMatchObject({ kind: 'revealed' });
      const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!.state as {
        presence: { coordinates: { columnIndex: number; rowIndex: number } };
      };
      expect(progress.presence.coordinates).toEqual(spot);
    });

    it.skip('REQ-LOOT-050: a second OPEN is refused and costs nothing', async () => {
      const { userId, heroId, spot } = await scene();
      const opened = await openAt(userId, heroId, spot);
      const again = await openAt(userId, heroId, spot);
      expect(again).toMatchObject({ result: 'rejected', code: 'ACTION_REJECTED' });
      expect(JSON.stringify(again.events)).toContain('STANDING_ON_TARGET');
      const after = (await kit.service.snapshot(userId, heroId)).aggregates.progress!.state as {
        knowledge: { current: number };
      };
      expect(after.knowledge.current).toBe(willOf(opened));
    });

    it.skip('REQ-LOOT-051: the same commandId twice charges the Will once', async () => {
      const { userId, heroId, spot } = await scene();
      const revision = await progressRevision(userId, heroId);
      const commandId = randomUUID();
      const first = await openAt(userId, heroId, spot, { revision, commandId });
      const second = await openAt(userId, heroId, spot, { revision, commandId });
      expect(first.result).toBe('applied');
      expect(second).toMatchObject({ result: 'applied', replayed: true });
      expect(willOf(second)).toBe(willOf(first));
    });

    it.skip("REQ-LOOT-052: another account cannot open a hero's chest", async () => {
      const { userId, heroId, spot } = await scene();
      const other = await kit.newPlayer();
      await expect(openAt(other.userId, heroId, spot)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      const held = await storedScene(userId, heroId);
      const tile = held.map.tiles.find(
        (t) =>
          t.coordinates.columnIndex === spot.columnIndex &&
          t.coordinates.rowIndex === spot.rowIndex,
      )!;
      expect(tokenOn(held.map, tile)?.hexobjectKey).toBe('chest');
    });

    async function storedScene(userId: string, heroId: string) {
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      const { presence } = await presenceOf(userId, heroId);
      return readStoredWorld(kit.db, expeditionId, presence.mapId);
    }

    const lootAround = (
      held: Awaited<ReturnType<typeof storedScene>>,
      spot: { columnIndex: number; rowIndex: number },
    ) =>
      getHexNeighbors(spot).flatMap((coord) => {
        const tile = held.map.tiles.find(
          (t) =>
            t.coordinates.columnIndex === coord.columnIndex &&
            t.coordinates.rowIndex === coord.rowIndex,
        );
        const object = (tile && tokenOn(held.map, tile)) as {
          hexobjectKey: string;
          groupType: string;
          quantity?: number;
        } | null;
        return object && ['loot', 'tool', 'equipment'].includes(object.groupType)
          ? [
              `${coord.columnIndex}:${coord.rowIndex}:${object.hexobjectKey}:${object.quantity ?? 1}`,
            ]
          : [];
      });

    async function serverSeed(userId: string, heroId: string) {
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      const presence = (
        (await kit.service.snapshot(userId, heroId)).aggregates.progress!.state as {
          presence: { mapId: string };
        }
      ).presence;
      const raw = await readServerDocument(kit.db, expeditionId, `srv-world:${presence.mapId}`);
      return (JSON.parse(raw!) as { worldSeed: string }).worldSeed;
    }

    it.skip('REQ-LOOT-066 / REQ-SAVE-19: the same commandId twice gives one charge and one set of items, and the second answer is marked replayed', async () => {
      const { userId, heroId, spot } = await scene();
      const revision = await progressRevision(userId, heroId);
      const commandId = randomUUID();
      const first = await openAt(userId, heroId, spot, { revision, commandId });
      const items = lootAround(await storedScene(userId, heroId), spot);
      const ledger = await kit.db.select().from(itemLedger).where(eq(itemLedger.heroId, heroId));
      const journal = await kit.db
        .select()
        .from(commandJournal)
        .where(eq(commandJournal.heroId, heroId));
      const second = await openAt(userId, heroId, spot, { revision, commandId });
      expect(items.length).toBeGreaterThan(0);
      expect(second).toMatchObject({
        result: 'applied',
        replayed: true,
        events: first.events,
        revealed: [],
        hero: null,
      });
      expect(await kit.db.select().from(itemLedger).where(eq(itemLedger.heroId, heroId))).toEqual(
        ledger,
      );
      expect(
        await kit.db.select().from(commandJournal).where(eq(commandJournal.heroId, heroId)),
      ).toEqual(journal);
      expect(await progressRevision(userId, heroId)).toBe(revision + 1);
      expect(willOf(second)).toBe(willOf(first));
      expect(lootAround(await storedScene(userId, heroId), spot)).toEqual(items);
    });

    it.skip('REQ-LOOT-067: two different commandIds at once let exactly one open the chest and place the items once', async () => {
      const { userId, heroId, spot } = await scene();
      const revision = await progressRevision(userId, heroId);
      const results = await Promise.all([
        openAt(userId, heroId, spot, { revision }),
        openAt(userId, heroId, spot, { revision }),
      ]);
      expect(results.filter((r) => r.result === 'applied')).toHaveLength(1);
      const winner = results.find((r) => r.result === 'applied')!;
      const placed = (
        winner.events.find((e) => e.type === 'CONTAINER_OPENED')!.payload as { placed: unknown[] }
      ).placed.length;
      expect(lootAround(await storedScene(userId, heroId), spot)).toHaveLength(placed);
    });

    it.skip('REQ-LOOT-068: no response and no projection carries the seed, a table or a discarded drop', async () => {
      const { userId, heroId, spot } = await scene();
      const opened = await openAt(userId, heroId, spot);
      const seed = await serverSeed(userId, heroId);
      const texts = [
        JSON.stringify(opened),
        JSON.stringify(await viewOf(userId, heroId)),
        JSON.stringify(await kit.service.snapshot(userId, heroId)),
      ];
      const placed = (
        opened.events.find((e) => e.type === 'CONTAINER_OPENED')!.payload as { placed: unknown[] }
      ).placed.length;
      for (const text of texts) {
        expect(text).not.toContain(seed);
        expect(text).not.toContain('"weight"');
        expect(text).not.toContain('"entries"');
      }
      expect(lootAround(await storedScene(userId, heroId), spot)).toHaveLength(placed);
    });

    it.skip('REQ-LOOT-069: a restored session shows the same items with the same quantities and the hero on the chest hex', async () => {
      const { userId, heroId, spot } = await scene();
      const opened = await openAt(userId, heroId, spot);
      const placed = (
        opened.events.find((e) => e.type === 'CONTAINER_OPENED')!.payload as {
          placed: { hex: { q: number; r: number }; itemKey: string; amount: number }[];
        }
      ).placed.map((p) => ({
        coordinates: axialToOffset(p.hex),
        itemKey: p.itemKey,
        amount: p.amount,
      }));
      const restored = await viewOf(userId, heroId);
      expect(restored.heroCoordinates).toEqual(spot);
      expect(lootAround(await storedScene(userId, heroId), spot).sort()).toEqual(
        placed
          .map(
            (p) =>
              `${p.coordinates.columnIndex}:${p.coordinates.rowIndex}:${p.itemKey}:${p.amount}`,
          )
          .sort(),
      );
    });

    it('REQ-LOOT-053: too little Will refuses and the chest stays full', async () => {
      const { userId, heroId, spot } = await scene();
      const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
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
            knowledge: { ...knowledge, current: 1 },
          },
        },
      });
      const refused = await openAt(userId, heroId, spot);
      expect(refused).toMatchObject({ result: 'rejected', code: 'ACTION_REJECTED' });
      expect((await viewOf(userId, heroId)).heroCoordinates).not.toEqual(spot);
    });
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
