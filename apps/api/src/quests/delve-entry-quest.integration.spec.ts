import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import {
  deserializeWorld,
  parseQuestRunDoc,
  serializeWorld,
  type ProgressState,
  type SerializedWorld,
} from '@hexoflat/engine';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { findShortestPath } from '@hexoflat/engine/hero-movement/pathfinding-service';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { createTestKit, envelope, type TestKit } from '../player/player-test-kit';
import { worldDocumentKey } from '../world/world-documents';
import { WorldService } from '../world/world.service';
import { onHeldMap, placeHeroIn, standBesideObject } from '../world/world-test-support';
import { QUEST_RUN_KEY, QuestRunService } from './quest-run.service';

const dbAvailable = inject('dbAvailable');
const { DELVE_DESCENT, DELVE_ENTRY_QUEST } = HEXOBJECT_KEYS;

describe.skipIf(!dbAvailable)('legacy entry quest on the held level (real Postgres)', () => {
  let kit: TestKit;
  let quests: QuestRunService;
  let worlds: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    quests = new QuestRunService(kit.db, kit.heroes);
    worlds = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  async function fixture() {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(worlds, userId, heroId, 'cave');
    const progress = async () => (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const { mapId } = ((await progress()).state as ProgressState).presence!;
    const raw = (await readServerDocument(kit.db, expeditionId, worldDocumentKey(mapId)))!;
    const held = deserializeWorld(JSON.parse(raw), 0);
    const markerTile = getHexNeighbors(held.heroCoordinates!)
      .map((hex) =>
        held.map.tiles.find(({ coordinates }) => coordinateKey(coordinates) === coordinateKey(hex)),
      )
      .find((tile) => tile?.isRevealed && !tile.hexobject && !tile.movementBlocked)!;
    markerTile.hexobject = HexObjectFactory.create(DELVE_ENTRY_QUEST, markerTile.coordinates);
    held.questEntrances = { 'seeker-1': markerTile.hexobject.id };
    delete held.entryPuzzle;
    for (const tile of held.map.tiles) tile.secretPathNumber = undefined;
    const marker = standBesideObject(held, DELVE_ENTRY_QUEST);
    const start = held.heroCoordinates!;
    const questId = Object.keys(held.questEntrances)[0];
    await kit.db.transaction((tx) =>
      writeServerDocument(
        tx,
        expeditionId,
        worldDocumentKey(mapId),
        JSON.stringify(serializeWorld(held)),
      ),
    );
    const send = async (type: string, payload: Record<string, unknown> = {}) => {
      const { revision } = await progress();
      const command = envelope(heroId, type, payload, revision, { aggregate: 'progress' });
      delete (command.command.payload as { revision?: number }).revision;
      return quests.execute(userId, command);
    };
    const state = async () => (await progress()).state as ProgressState;
    const doc = async () =>
      parseQuestRunDoc((await readServerDocument(kit.db, expeditionId, QUEST_RUN_KEY))!);
    return {
      userId,
      heroId,
      expeditionId,
      mapId,
      marker,
      start,
      questId,
      send,
      progress,
      state,
      doc,
    };
  }

  it('returns to the original hex, applies the reveal to that saved level and permits descent', async () => {
    const {
      userId,
      heroId,
      expeditionId,
      mapId,
      marker,
      start,
      questId,
      send,
      progress,
      state,
      doc,
    } = await fixture();
    const before = await state();
    const entered = await send('QUEST_ENTER', { questId });
    expect(entered).toMatchObject({ result: 'applied', quest: { phase: 'walking', start } });
    const storedRun = await doc();
    expect(storedRun.run.field).toMatchObject({ origin: 'cave', exit: marker });
    expect(storedRun.camp).toEqual({ locationKey: 'cave', mapId, coordinates: start });
    expect(JSON.stringify(entered)).not.toContain(storedRun.run.seed);
    expect(entered.quest).not.toHaveProperty('trail');

    for (const hex of storedRun.run.trail)
      expect((await send('QUEST_STEP', { hex })).result).toBe('applied');
    const opened = (await send('QUEST_OPEN_CHEST')).quest!;
    expect(opened.phase).toBe('collect');
    const blocked = new Set([
      coordinateKey(opened.chest!.hex),
      ...opened.collect!.ground.map(({ hex }) => coordinateKey(hex)),
    ]);
    const board = {
      tiles: opened.board!.floor.map((coordinates) => ({
        coordinates,
        isRevealed: true,
        hexobject: null,
        movementBlocked: blocked.has(coordinateKey(coordinates)),
      })),
    };
    const route = getHexNeighbors(marker)
      .map((target) => findShortestPath(board, opened.position, target))
      .find((path) => path !== null)!;
    for (const hex of route.slice(1))
      expect((await send('QUEST_STEP', { hex })).result).toBe('applied');
    const returned = await send('QUEST_PAUSE');
    expect(returned).toMatchObject({ result: 'applied', quest: null, world: { mapId } });
    expect(returned.events.map(({ type }) => type)).toContain('QUEST_COMPLETED');
    const descent = returned.world!.map.tiles.find(
      ({ hexobject }) => hexobject?.hexobjectKey === DELVE_DESCENT,
    );
    expect(descent).toMatchObject({ isRevealed: true });
    expect(returned.events).toContainEqual({
      type: 'EFFECT_APPLIED',
      payload: { effectId: 'reveal-object', target: descent!.coordinates },
    });
    expect(await state()).toMatchObject({
      presence: { mapId, coordinates: start },
      quests: before.quests,
    });
    const reloaded = (await worlds.ensure(userId, heroId, 'cave')) as SerializedWorld;
    expect(reloaded.map.tiles).toContainEqual(descent);
    expect(reloaded.questEntrances).toBeUndefined();

    const raw = (await readServerDocument(kit.db, expeditionId, worldDocumentKey(mapId)))!;
    const held = deserializeWorld(JSON.parse(raw), 0);
    const coordinates = standBesideObject(held, DELVE_DESCENT);
    await kit.db.transaction((tx) =>
      writeServerDocument(
        tx,
        expeditionId,
        worldDocumentKey(mapId),
        JSON.stringify(serializeWorld(held)),
      ),
    );
    const savedProgress = await progress();
    const payload = onHeldMap(
      'WORLD_TRAVEL',
      { via: { kind: 'gate', coordinates } },
      savedProgress.state,
    );
    const travel = envelope(heroId, 'WORLD_TRAVEL', payload, savedProgress.revision, {
      aggregate: 'progress',
    });
    delete (travel.command.payload as { revision?: number }).revision;
    expect((await worlds.execute(userId, travel)).events).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: 'DELVE_LEVEL_BUILT' })]),
    );
  });

  it('keeps the quest marker and hidden descent after failure and charges 20 Will on retry', async () => {
    const { mapId, marker, questId, send, state } = await fixture();
    const balance = (await state()).knowledge.current;
    const entered = await send('QUEST_ENTER', { questId });
    expect(entered.result).toBe('applied');
    expect((await state()).knowledge.current).toBe(balance - 20);
    const failed = await send('QUEST_GIVE_UP');
    expect(failed.events.map(({ type }) => type)).toContain('QUEST_FAILED');
    expect(failed.world).toMatchObject({
      mapId,
      questEntrances: { [questId]: `${coordinateKey(marker)}:${DELVE_ENTRY_QUEST}` },
    });
    expect(
      failed.world!.map.tiles.some(({ hexobject }) => hexobject?.hexobjectKey === DELVE_DESCENT),
    ).toBe(false);
    expect((await send('QUEST_ENTER', { questId })).result).toBe('applied');
    expect((await state()).knowledge.current).toBe(balance - 40);
  });
});
