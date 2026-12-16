import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { type ProgressState, type SerializedWorld } from '@hexoflat/engine';
import { deserializeWorld } from './world-test-support';
import { objectDestinationAction } from '@hexoflat/engine/map/object-transition';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { ensureExpedition, readServerDocument } from '../expedition/expedition-store';
import { createTestKit, envelope, type TestKit } from '../player/player-test-kit';
import { QuestRunService } from '../quests/quest-run.service';
import { worldDocumentKey } from './world-documents';
import { WorldService } from './world.service';
import { onHeldMap, placeHeroIn } from './world-test-support';
import { servedHidden, servedTop } from '@hexoflat/engine/world/served-tile-test-setup';

const dbAvailable = inject('dbAvailable');
const { DELVE_DESCENT } = HEXOBJECT_KEYS;

describe.skipIf(!dbAvailable)('REQ-DELVE-012 secret path on the held level (real Postgres)', () => {
  let kit: TestKit;
  let worlds: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    worlds = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  it('REQ-DELVE-003 resets held maps only with dev fixtures and safely replays the reset', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(worlds, userId, heroId, 'cave');
    const progress = async () => (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    const before = await progress();
    const { mapId } = (before.state as ProgressState).presence!;
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const input = envelope(heroId, 'DEV_RESET_DELVES', { expectedMapId: mapId }, before.revision, {
      aggregate: 'progress',
    });
    delete (input.command.payload as { revision?: number }).revision;

    try {
      vi.stubEnv('HEXOFLAT_E2E_FIXTURES', '');
      await expect(worlds.execute(userId, input)).rejects.toThrow('FORBIDDEN');
      expect(await readServerDocument(kit.db, expeditionId, worldDocumentKey(mapId))).toBeTruthy();

      vi.stubEnv('HEXOFLAT_E2E_FIXTURES', '1');
      const reset = await worlds.execute(userId, input);
      expect(reset).toMatchObject({
        result: 'applied',
        travel: { locationKey: 'camping' },
        events: [{ type: 'DELVES_RESET', payload: { heroId } }],
      });
      expect(await readServerDocument(kit.db, expeditionId, worldDocumentKey(mapId))).toBeNull();
      expect((await progress()).state).toMatchObject({
        presence: { locationKey: 'camping' },
        knowledge: (before.state as ProgressState).knowledge,
      });
      expect(await worlds.execute(userId, input)).toMatchObject({ replayed: true });
      expect((await progress()).revision).toBe(before.revision + 1);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.skip('persists every step, sends only visible clues and reveals the descent on the same map', async () => {
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(worlds, userId, heroId, 'cave');
    const progress = async () => (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const { mapId } = ((await progress()).state as ProgressState).presence!;
    const held = async () => {
      const raw = (await readServerDocument(kit.db, expeditionId, worldDocumentKey(mapId)))!;
      return deserializeWorld(JSON.parse(raw), 0);
    };
    const { entryPuzzle: puzzle } = await held();
    expect(puzzle).toBeDefined();
    const first = (await worlds.snapshot(userId, heroId)) as SerializedWorld;
    expect(first).not.toHaveProperty('entryPuzzle');
    expect(first.map.tiles.some((tile) => servedHidden(tile))).toBe(false);
    expect(first.map.tiles.some((tile) => objectDestinationAction(servedTop(tile), 'QUEST'))).toBe(
      false,
    );
    expect(first.map.tiles.some(({ secretPathNumber }) => secretPathNumber?.hint)).toBe(true);
    const quests = new QuestRunService(kit.db, kit.heroes);
    const enterQuest = envelope(
      heroId,
      'QUEST_ENTER',
      { questId: 'seeker-1' },
      (await progress()).revision,
      {
        aggregate: 'progress',
      },
    );
    delete (enterQuest.command.payload as { revision?: number }).revision;
    expect(await quests.execute(userId, enterQuest)).toMatchObject({
      result: 'rejected',
      code: 'NOT_AT_QUEST_ENTRANCE',
      quest: null,
    });
    const send = async (type: 'WORLD_STEP' | 'WORLD_TRAVEL', payload: Record<string, unknown>) => {
      const { state, revision } = await progress();
      const command = envelope(heroId, type, onHeldMap(type, payload, state), revision, {
        aggregate: 'progress',
      });
      delete (command.command.payload as { revision?: number }).revision;
      return worlds.execute(userId, command);
    };
    for (const [index, target] of puzzle!.trail.entries()) {
      const result = await send('WORLD_STEP', { target });
      expect(result.result).toBe('applied');
      expect((await held()).entryPuzzle?.solved).toBe(index + 1);
      if (index === puzzle!.trail.length - 1)
        expect(result.events).toContainEqual({
          type: 'EFFECT_APPLIED',
          payload: { effectId: 'reveal-object', target: puzzle!.descent },
        });
    }
    const solved = (await worlds.snapshot(userId, heroId)) as SerializedWorld;
    expect(solved).toMatchObject({ mapId, heroCoordinates: puzzle!.trail.at(-1) });
    expect(
      solved.map.tiles.find((tile) => servedTop(tile)?.hexobjectKey === DELVE_DESCENT),
    ).toMatchObject({ coordinates: puzzle!.descent, isRevealed: true });
    const travel = await send('WORLD_TRAVEL', {
      via: { kind: 'gate', coordinates: puzzle!.descent },
    });
    expect(travel.result).toBe('applied');
    expect(travel.events).toContainEqual(expect.objectContaining({ type: 'DELVE_LEVEL_BUILT' }));
  });
});
