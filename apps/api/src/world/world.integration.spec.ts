import { openBoard } from '@hexoflat/engine/world/open-board';
import { readSavedStacks } from './placement-documents';
import { SaveDocumentInvalidError } from '@hexoflat/engine/world/save-document-error';
import { readWorldIndex } from './world-index';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import {
  journalOf,
  onHeldMap,
  placeHeroIn,
  revealedConnector,
  storedGameplay,
} from './world-test-support';
import { createServerWorld, teleportHero } from '@hexoflat/engine/world/hero-presence-test-setup';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { contentKey } from '@hexoflat/engine/content/content-keys';
import type { GameDay } from '@hexoflat/engine/game-day/game-day-state';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { commandJournal, expeditionBlobs, itemLedger } from '../db/schema';
import {
  ensureExpedition,
  patchBlobs,
  loadBlobs,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { heroHistory } from '../player/admin-tools';
import { loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
import { createTestKit, envelope, type TestKit } from '../player/player-test-kit';
import {
  deleteWorldDocuments,
  expeditionGame,
  loadWorldDocument,
  readStoredWorldHeader,
  saveWorldDocument,
} from './world-documents';
import * as worldDocuments from './world-documents';
import {
  readStoredWorld,
  servedHeroCell,
  storeHeroOn,
  withLoadedTestCell,
} from './world-test-support';
import { WorldService, worldResponseSchema, type WorldResponse } from './world.service';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import {
  clientWorldSnapshotSchema,
  type ClientWorldSnapshot,
} from '@hexoflat/engine/world/server-world';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { fixtureTokenId } from '@hexoflat/engine/world/token-ids-test-setup';
import {
  coverTestToken,
  putTestToken,
  testGame,
} from '@hexoflat/engine/world/game-boards-test-setup';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { croupierOf, GameBoards } from '@hexoflat/engine/world/game-boards';
import {
  exploreBoard,
  exploreCells,
  hideCells,
  isExplored,
} from '@hexoflat/engine/world/exploration-test-setup';
import { readExploredKeys } from './exploration-documents';
import { heroCellOf } from '@hexoflat/engine/world/hero-presence';
import type * as EnabledTokenKinds from '@hexoflat/engine/world/enabled-token-kinds';

vi.mock('@hexoflat/engine/world/enabled-token-kinds', async (importOriginal) => {
  const original = await importOriginal<typeof EnabledTokenKinds>();
  const enabled = new Set(original.ENABLED_TOKEN_KINDS);
  enabled.delete('mountain');
  return { ...original, ENABLED_TOKEN_KINDS: enabled };
});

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
    const loaded = await readStoredWorld(kit.db, expeditionId, presence.mapId);
    const spot = getHexNeighbors(heroCellOf(loaded)!).find((hex) => {
      const tile = loaded.map.cells.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return !!tile && tokenIdOn(loaded.map, tile) === null && tile.cellType === 'ground';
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
    exploreCells(loaded.map, tile.coordinates);
    await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, loaded));
    return { spot, targetId: fixtureTokenId(key, spot), expeditionId, mapId: presence.mapId };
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

  describe('REQ-TF a save whose hero stands where a drawn token now lies', () => {
    const at = (columnIndex: number, rowIndex: number) => ({ columnIndex, rowIndex });

    async function heroSavedAt(cell: IHexCoordinates) {
      const { userId, heroId } = await kit.newPlayer();
      const mapId = (await arrive(userId, heroId, 'silesia')).hero!.mapId;
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      await kit.db.transaction(async (tx) => {
        const raw = await readServerDocument(tx, expeditionId, 'srv-placement');
        const placement = JSON.parse(raw!) as {
          boards: Record<string, Record<string, { id: string }[]>>;
        };
        const hero = Object.values(placement.boards[mapId])
          .flat()
          .find(({ id }) => id === heroId)!;
        placement.boards[mapId] = { [coordinateKey(cell)]: [hero] };
        await writeServerDocument(tx, expeditionId, 'srv-placement', JSON.stringify(placement));
        const { progress } = await loadAggregatesForUpdate(tx, heroId, ['progress']);
        await saveAggregate(tx, heroId, 'progress', progress!.revision, {
          ...progress!.state,
          presence: { ...progress!.state.presence!, coordinates: cell },
        });
      });
      return { userId, heroId, expeditionId, mapId };
    }

    const served = async (userId: string, heroId: string) =>
      (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;

    it.each([
      { kind: 'tree', cell: at(5, 5), stands: at(5, 4) },
      { kind: 'boulder', cell: at(10, 2), stands: at(9, 1) },
    ])(
      'REQ-TF-001 REQ-TF-002 the save opens, the $kind keeps its cell and the hero stands beside it',
      async ({ kind, cell, stands }) => {
        const { userId, heroId, mapId } = await heroSavedAt(cell);

        const first = await served(userId, heroId);
        const again = await served(userId, heroId);

        expect(servedHeroCell(first)).toEqual(stands);
        expect(first.tokens.filter(({ id }) => id === heroId)).toHaveLength(1);
        expect(first.tokens).toContainEqual(
          expect.objectContaining({
            id: `${mapId}:${coordinateKey(cell)}`,
            kind,
            coordinates: cell,
          }),
        );
        expect(again.tokens).toEqual(first.tokens);
      },
    );

    it('REQ-TF-006 REQ-TF-007 the next step starts from the new cell and is saved once', async () => {
      const { userId, heroId, expeditionId, mapId } = await heroSavedAt(at(5, 5));

      const moved = await send(userId, heroId, 'WORLD_MOVE_TO', { target: at(4, 4) });

      expect(moved).toMatchObject({ result: 'applied', hero: { coordinates: at(4, 4) } });
      const stacks = await kit.db.transaction((tx) => readSavedStacks(tx, expeditionId, mapId));
      expect(stacks).toMatchObject([{ at: at(4, 4), tokens: [{ id: heroId }] }]);
      expect(servedHeroCell(await served(userId, heroId))).toEqual(at(4, 4));
    });

    it('REQ-TF-005 a hero on an open cell keeps it', async () => {
      const { userId, heroId } = await kit.newPlayer();
      const { coordinates } = (await arrive(userId, heroId, 'silesia')).hero!;

      expect(servedHeroCell(await served(userId, heroId))).toEqual(coordinates);
    });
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
    const loaded = await readStoredWorld(kit.db, expeditionId, presence.mapId);
    return getHexNeighbors(heroCellOf(loaded)!).find((hex) => {
      const tile = loaded.map.cells.find(
        (t) =>
          t.coordinates.columnIndex === hex.columnIndex && t.coordinates.rowIndex === hex.rowIndex,
      );
      return (
        !!tile &&
        isExplored(loaded.map, tile.coordinates) &&
        tokenIdOn(loaded.map, tile) === null &&
        tile.cellType === 'ground'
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
      at: servedHeroCell(before),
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
    exploreCells(held.map, proofStart, proofStep);
    hideCells(held.map, proofHidden);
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
      HexObjectFactory.create(id, HEXOBJECT_KEYS.BOULDER),
    );
    await kit.db.transaction(async (tx) => {
      await saveWorldDocument(tx, expeditionId, held);
      await deleteWorldDocuments(tx, expeditionId, [held.map.id]);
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
    coverTestToken(held.map, tile, HexObjectFactory.create('lower', HEXOBJECT_KEYS.BOULDER));
    await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));

    const reloaded = await kit.db.transaction(async (tx) => {
      const stored = await readStoredWorldHeader(tx, expeditionId, held.map.id);
      const stacks = await readSavedStacks(tx, expeditionId, held.map.id);
      const explored = await readExploredKeys(tx, expeditionId, held.map.id);
      const game = testGame();
      const world = openBoard(
        { kind: 'STORED', document: stored!.document, stacks, explored, drawnChanges: [] },
        { heroId, sight: { equip: {} }, game },
      );
      return game.tokens.stackAt(world.map, proofStep).map(({ id }) => id);
    });

    expect(reloaded).toEqual(['lower', 'upper']);
    const raw = await readServerDocument(kit.db, expeditionId, `srv-world:${held.map.id}`);
    expect(raw).not.toContain('tokens');
  });

  it('REQ-SAVE-29 refuses a saved token of a disabled kind with a typed error', async () => {
    const { player, held } = await reachProof();
    const { expeditionId, heroId } = player;
    const tile = held.map.tileAt(proofStep)!;
    putTestToken(held.map, tile, HexObjectFactory.create('mountain', HEXOBJECT_KEYS.MOUNTAIN));
    await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));

    const loading = kit.db.transaction((tx) =>
      loadWorldDocument(tx, { expeditionId, heroId, mapId: held.map.id, presence: null }),
    );

    await expect(loading).rejects.toBeInstanceOf(SaveDocumentInvalidError);
  });

  it('REQ-MOVE-52 WORLD_MOVE_TO returns reach for applied and replay replies but does not load on conflict', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const entered = await arrive(userId, heroId, 'silesia');
    const target = await firstStepTarget(userId, heroId);
    const revision = entered.aggregates.progress!.revision;
    const commandId = randomUUID();

    const walked = await send(userId, heroId, 'WORLD_MOVE_TO', { target }, { commandId, revision });
    expect(walked.result).toBe('applied');
    expect(walked.reach?.length).toBeGreaterThan(0);
    expect(await world.snapshot(userId, heroId)).toMatchObject({ reach: walked.reach });

    using loading = vi.spyOn(worldDocuments, 'loadWorldDocument');
    const conflict = await send(userId, heroId, 'WORLD_MOVE_TO', { target }, { revision });
    expect(conflict).toMatchObject({ result: 'conflict', code: 'REVISION_CONFLICT' });
    expect(conflict).not.toHaveProperty('reach');
    expect(loading).not.toHaveBeenCalled();

    const replay = await send(userId, heroId, 'WORLD_MOVE_TO', { target }, { commandId, revision });
    expect(replay).toMatchObject({ replayed: true, hero: walked.hero, reach: walked.reach });
    expect(loading).toHaveBeenCalledOnce();
  });

  it('REQ-MOVE-34 refuses a hidden KNOWLEDGE landing without changing world or progress', async () => {
    const { player, held } = await reachProof();
    teleportHero(held, proofStep);
    hideCells(held.map, proofHidden);
    await storeHeroOn(kit.db, player, held);
    const before = await kit.service.snapshot(player.userId, player.heroId);
    expect(isExplored(held.map, proofHidden)).toBe(false);

    const moved = await knowledgeStep(player.userId, player.heroId, proofHidden);

    expect(moved).toMatchObject({ result: 'rejected', code: 'BLOCKED' });
    expect(await kit.service.snapshot(player.userId, player.heroId)).toEqual(before);
    const saved = await readStoredWorld(kit.db, player.expeditionId, held.map.id);
    expect(heroCellOf(saved)).toEqual(proofStep);
    expect(isExplored(saved.map, proofHidden)).toBe(false);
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
    const saved = await readStoredWorld(kit.db, player.expeditionId, held.map.id);

    expect({ knowledge: moved.code, walk: walked.code }).toEqual({
      knowledge: undefined,
      walk: undefined,
    });
    expect(moved.revealed).toEqual(walked.walk?.steps[0].revealed);
    expect(moved.revealed).toContainEqual(expect.objectContaining({ coordinates: proofHidden }));
    expect(heroCellOf(saved)).toEqual(proofStep);
    expect(isExplored(saved.map, proofHidden)).toBe(true);
  });

  it('REQ-MOVE-39 refuses a KNOWLEDGE step onto an impassable explored hex', async () => {
    const { player, held } = await reachProof();
    await storeHeroOn(kit.db, player, held, proofStart);
    using blocked = withLoadedTestCell(held.map.id, proofStep, { cellType: 'water' });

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
      if (loaded && loaded.map.id === held.map.id) {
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
    const saved = await readStoredWorld(kit.db, player.expeditionId, held.map.id);
    expect(heroCellOf(saved)).toEqual(proofStep);
    expect(saved.engagement).toMatchObject({ ambush: true });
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
    expect(servedHeroCell(await world.snapshot(userId, heroId))).toEqual(target);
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
    exploreBoard(held.map);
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
        tile.cellType === 'ground' &&
        getHexNeighbors(exit.coordinates).some(
          (hex) => coordinateKey(tile.coordinates) === coordinateKey(hex),
        ),
    )!;
    teleportHero(held, approach.coordinates);
    hideCells(held.map, hidden.coordinates);
    await storeHeroOn(kit.db, { heroId, expeditionId }, held);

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
        expectedMapId: held.map.id,
      };
      const options = { commandId: randomUUID(), revision: await progressRevision(userId, heroId) };
      const first = await send(userId, heroId, type, payload, options);
      expect(first.reach?.length).toBeGreaterThan(0);
      expect(first.reach).toEqual(first.travel?.world.reach);
      const destination = await readStoredWorld(kit.db, expeditionId, first.hero!.mapId);
      const cell = destination.map.cells.find(
        ({ coordinates }) => !isExplored(destination.map, coordinates),
      )!;
      exploreCells(destination.map, cell.coordinates);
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
    const payload = { target: exit.coordinates, expectedMapId: held.map.id };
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
    await storeHeroOn(kit.db, { heroId, expeditionId }, held, { columnIndex: 9, rowIndex: 6 });
    const payload = {
      expectedMapId: entered.hero!.mapId,
      toolId: `${heroId}:hand:weapon`,
      targetId: `${entered.hero!.mapId}:9:5`,
      action: 'ENTER',
    };
    const options = { commandId: randomUUID(), revision: await progressRevision(userId, heroId) };
    const first = await send(userId, heroId, 'WORLD_INTERACT', payload, options);

    const replay = await send(userId, heroId, 'WORLD_INTERACT', payload, options);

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
    const payload = { target: exit.coordinates, expectedMapId: held.map.id };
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
    const payload = { target: exit.coordinates, expectedMapId: held.map.id };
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

    const missing = await send(userId, heroId, 'WORLD_TRAVEL', { via: { kind: 'exit' } });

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
    const entered = await arrive(userId, heroId, 'silesia-north');
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const held = await readStoredWorld(kit.db, expeditionId, entered.hero!.mapId);
    const target = { columnIndex: 0, rowIndex: 8 };
    exploreBoard(held.map);
    for (const { id } of GameBoards.ofBoard(held.map).tokens.stackAt(held.map, target))
      croupierOf(held.map).removeToken(held.map, id);
    await storeHeroOn(kit.db, { heroId, expeditionId }, held, { columnIndex: 1, rowIndex: 8 });
    using connector = withLoadedTestCell(held.map.id, target, {
      cellType: 'ground',
      mapConnector: 'W',
    });

    const result = await send(userId, heroId, 'WORLD_MOVE_TO', { target });

    expect(connector).toHaveBeenCalled();
    expect(result).toMatchObject({
      result: 'applied',
      hero: { mapId: held.map.id, coordinates: target },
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
    exploreBoard(held.map);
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
    const next = await firstStepTarget(userId, heroId);
    const racing = await Promise.all(
      Array.from({ length: 10 }, () =>
        send(
          userId,
          heroId,
          'WORLD_MOVE_TO',
          { target: next },
          { revision: a.aggregates.progress!.revision + 1 },
        ),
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
      ['WORLD_INTERACT', { toolId: 'hand', targetId: 'portal', action: 'ENTER' }],
      ['WORLD_TRAVEL', { via: { kind: 'exit' } }],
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
          command: { type: 'WORLD_TRAVEL', payload: { heroId, via: { kind: 'exit' } } },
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

  describe('the removed WORLD_ACTION command', () => {
    const REMOVED = {
      coordinates: { columnIndex: 1, rowIndex: 1 },
      actionType: 'TAKE',
      toolKey: HEXOBJECT_KEYS.HAND,
    };

    async function playerInCamp() {
      const { userId, heroId } = await kit.newPlayer();
      await arrive(userId, heroId, 'camping');
      return { userId, heroId, expeditionId: await ensureExpedition(kit.db, userId, heroId) };
    }

    async function storedRemovedAction(userId: string, heroId: string) {
      const commandId = randomUUID();
      const revision = await progressRevision(userId, heroId);
      await kit.db.insert(commandJournal).values({
        commandId,
        userId,
        heroId,
        aggregateKind: 'progress',
        commandType: 'WORLD_ACTION',
        payload: { heroId, ...REMOVED },
        expectedRevision: revision,
        result: 'rejected',
        reason: 'ACTION_REJECTED',
        events: [
          {
            type: 'HEX_ACTION_START_REJECTED',
            payload: { ...REMOVED, message: 'The chest is broken and cannot be opened.' },
          },
        ],
        newRevision: null,
      });
      return commandId;
    }

    it('REQ-TM-060 a WORLD_ACTION payload is refused and changes no state', async () => {
      const player = await playerInCamp();
      const gameplay = await storedGameplay(kit.db, player);
      const journal = await journalOf(kit.db, player);

      const refused = send(player.userId, player.heroId, 'WORLD_ACTION', REMOVED);

      await expect(refused).rejects.toMatchObject({ code: 'UNKNOWN_COMMAND' });
      expect(await storedGameplay(kit.db, player)).toEqual(gameplay);
      expect(await journalOf(kit.db, player)).toEqual(journal);
    });

    it('REQ-TM-065 the hero history still shows a stored WORLD_ACTION', async () => {
      const { userId, heroId } = await playerInCamp();
      const commandId = await storedRemovedAction(userId, heroId);

      const { journal } = await heroHistory(kit.db, heroId);

      expect(journal.at(-1)).toMatchObject({ commandId, commandType: 'WORLD_ACTION' });
    });

    it('REQ-TM-065 a stored WORLD_ACTION does not stop the replay of another command', async () => {
      const { userId, heroId } = await playerInCamp();
      await storedRemovedAction(userId, heroId);
      const target = await firstStepTarget(userId, heroId);
      const options = { commandId: randomUUID(), revision: await progressRevision(userId, heroId) };
      const first = await send(userId, heroId, 'WORLD_MOVE_TO', { target }, options);

      const replay = await send(userId, heroId, 'WORLD_MOVE_TO', { target }, options);

      expect(first.result).toBe('applied');
      expect(replay).toMatchObject({ result: 'applied', replayed: true, events: first.events });
    });

    it('REQ-TM-065 a repeated WORLD_ACTION is refused and keeps its stored record', async () => {
      const player = await playerInCamp();
      const { userId, heroId } = player;
      const commandId = await storedRemovedAction(userId, heroId);
      const journal = await journalOf(kit.db, player);

      const repeated = send(userId, heroId, 'WORLD_ACTION', REMOVED, { commandId });

      await expect(repeated).rejects.toMatchObject({ code: 'UNKNOWN_COMMAND' });
      expect(await journalOf(kit.db, player)).toEqual(journal);
    });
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
    const { targetId } = await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.CAVE_ENTRANCE);
    const travelled = await send(userId, heroId, 'WORLD_INTERACT', {
      toolId: `${heroId}:hand:weapon`,
      targetId,
      action: 'ENTER',
    });
    expect(travelled.result).toBe('applied');
    expect(travelled.travel?.locationKey).toBe('cave');
    const after = await presenceOf(userId, heroId);
    expect(after.presence).toMatchObject({ locationKey: 'cave' });
    expect(after.knowledge.current).toBe(48);
    expect(after.day).toMatchObject({ willSpent: 2, caveTrips: 1 });
    expect(travelled.hero).toMatchObject({ locationKey: 'cave' });
  });

  it('refuses to travel from nowhere', async () => {
    const lost = await kit.newPlayer();
    expect(
      await send(lost.userId, lost.heroId, 'WORLD_TRAVEL', { via: { kind: 'exit' } }),
    ).toMatchObject({ result: 'rejected', code: 'NO_WORLD' });
  });

  it.skip('leaves a dungeon through its gate: the delve is free, its level is gone and no other is built @needs-tokens:drawn', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const first = await arrive(userId, heroId, 'cave');
    const oldMapId = first.hero!.mapId;
    const { targetId } = await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.CAVE_EXIT);
    await placeBesideHero(userId, heroId, HEXOBJECT_KEYS.GRAVE);
    const travelled = await send(userId, heroId, 'WORLD_INTERACT', {
      toolId: `${heroId}:hand:weapon`,
      targetId,
      action: 'ENTER',
    });
    expect(travelled.result).toBe('applied');
    expect(travelled.travel).not.toHaveProperty('refreshed');
    expect(travelled.touched?.map(({ locationKey }) => locationKey) ?? []).not.toContain('cave');
    expect(await world.ensure(userId, heroId, 'cave')).toBeNull();
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    expect(await readServerDocument(kit.db, expeditionId, `srv-world:${oldMapId}`)).toBeNull();
    const state = await presenceOf(userId, heroId);
    expect(state.presence.locationKey).toBe('silesia');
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
      drawingHash: string;
    };
    expect(stored).toMatchObject({ format: 'static-board-cells-v4', locationKey: 'silesia' });
    expect(stored).not.toHaveProperty('map');
    expect(stored).not.toHaveProperty('contentVersion');
    expect(stored.drawingHash).toBe(served.descriptor.drawingHash);
    expect(stored).not.toHaveProperty('tokens');

    expect(await world.ensure(userId, heroId, 'silesia')).toEqual(served);
    await kit.db.transaction((tx) =>
      writeServerDocument(
        tx,
        expeditionId,
        docKey,
        JSON.stringify({ ...stored, format: 'static-board-cells-v3' }),
      ),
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
    const standing = heroCellOf(await readStoredWorld(kit.db, expeditionId, mapId));
    const docKey = `srv-world:${mapId}`;
    const kept = (await world.ensure(userId, heroId, 'silesia')) as Served;
    expect(kept.boardId).toBe(mapId);
    const currentHash = kept.descriptor.drawingHash;
    const drawnExits = exitsOn(kept);
    expect(drawnExits).toBeGreaterThan(0);

    const saved = JSON.parse((await readServerDocument(kit.db, expeditionId, docKey))!) as {
      drawingHash: string;
    };
    saved.drawingHash = 'drawn-before';
    await kit.db.transaction((tx) =>
      writeServerDocument(tx, expeditionId, docKey, JSON.stringify(saved)),
    );

    const redrawn = (await world.ensure(userId, heroId, 'silesia')) as Served;
    expect(redrawn.boardId).toBe(mapId);
    expect(redrawn.descriptor.drawingHash).toBe(currentHash);
    expect(exitsOn(redrawn)).toBe(drawnExits);
    const held = await readStoredWorld(kit.db, expeditionId, mapId);
    expect(heroCellOf(held)).toEqual(standing);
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
    const entered = await enter(userId, heroId, 'camping');
    const home = entered.hero!.coordinates!;
    const away = await firstStepTarget(userId, heroId);
    const results = await Promise.allSettled(
      Array.from({ length: 40 }, async (_, i) => {
        if (i % 2 === 0) {
          return send(
            userId,
            heroId,
            'WORLD_MOVE_TO',
            { target: i % 4 ? home : away },
            { revision: undefined },
          );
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
