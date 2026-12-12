import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { parseQuestRunDoc } from '@hexoflat/engine';
import type { Presence } from '@hexoflat/engine/aggregates/progress-state';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS, type THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { putTestToken } from '@hexoflat/engine/world/game-boards-test-setup';
import { heroSpotOf } from '@hexoflat/engine/world/hero-token';
import { battleBoardMapId } from '@hexoflat/engine/battle/battle-field';
import { participantById, positionOf } from '@hexoflat/engine/battle/participants';
import { expeditionBlobs } from '../db/schema';
import { ensureExpedition, readServerDocument } from '../expedition/expedition-store';
import { loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
import { createTestKit, envelope, type TestKit } from '../player/player-test-kit';
import { QuestRunService } from '../quests/quest-run.service';
import { arriveAtQuestEntrance } from '../test-support/quest-entrance';
import { gameBoardsOf, loadWorldDocument } from './world-documents';
import {
  EHexActionTypeForTests,
  readStoredWorld,
  onHeldMap,
  placeHeroIn,
  standBesideObject,
  storeHeroOn,
} from './world-test-support';
import { WorldService, type WorldResponse } from './world.service';
import { participantsOf, setHp } from '@hexoflat/engine/battle/participants';

const dbAvailable = inject('dbAvailable');
const CAMP = 'camping';

type Hex = { columnIndex: number; rowIndex: number };
type Place = { locationKey: string; mapId: string; coordinates: Hex | null } | null;
type Projection = { locationKey: string; mapId: string; heroCoordinates: Hex | null };

class Labels {
  private readonly boards = new Map<string, string>();
  private readonly cells = new Map<string, string>();

  board(mapId: string): string {
    if (!this.boards.has(mapId)) this.boards.set(mapId, `board#${this.boards.size + 1}`);
    return this.boards.get(mapId)!;
  }

  cell(locationKey: string, mapId: string, at: Hex | null): string | null {
    if (!at) return null;
    if (locationKey === CAMP) return coordinateKey(at);
    const key = `${mapId}@${coordinateKey(at)}`;
    if (!this.cells.has(key)) this.cells.set(key, `cell#${this.cells.size + 1}`);
    return this.cells.get(key)!;
  }

  place(place: Place) {
    if (!place) return null;
    const { locationKey, mapId, coordinates } = place;
    return {
      locationKey,
      mapId: this.board(mapId),
      coordinates: this.cell(locationKey, mapId, coordinates),
    };
  }

  projection(world: Projection | null) {
    if (!world) return null;
    const { locationKey, mapId, heroCoordinates } = world;
    return this.place({ locationKey, mapId, coordinates: heroCoordinates });
  }

  response(answer: WorldResponse) {
    const progress = answer.aggregates.progress?.state as { presence?: Place } | undefined;
    return {
      result: answer.result,
      code: answer.code ?? null,
      hero: this.place(answer.hero),
      presence: progress ? this.place(progress.presence ?? null) : 'absent',
      travel: answer.travel ? this.projection(answer.travel.world as Projection) : null,
      touched: (answer.touched ?? []).map(({ world }) => this.projection(world as Projection)),
    };
  }
}

describe.skipIf(!dbAvailable)('the hero position in API answers (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;
  let quests: QuestRunService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
    quests = new QuestRunService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  async function send(
    userId: string,
    heroId: string,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<WorldResponse> {
    const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return world.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: progress.revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, progress.state) } },
    });
  }

  async function presenceOf(userId: string, heroId: string): Promise<Place> {
    const state = (await kit.service.snapshot(userId, heroId)).aggregates.progress!.state as {
      presence: Place;
    };
    return state.presence;
  }

  async function freeStep(userId: string, heroId: string): Promise<Hex> {
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const presence = (await presenceOf(userId, heroId))!;
    const held = await readStoredWorld(kit.db, expeditionId, presence.mapId);
    const tiles = new Map(held.map.tiles.map((tile) => [coordinateKey(tile.coordinates), tile]));
    return getHexNeighbors(presence.coordinates!)
      .filter((hex) => {
        const tile = tiles.get(coordinateKey(hex));
        return (
          !!tile &&
          tile.isRevealed &&
          tile.tokenId === null &&
          tile.terrain === 'ground' &&
          !tile.exit
        );
      })
      .sort((a, b) => a.rowIndex - b.rowIndex || a.columnIndex - b.columnIndex)[0];
  }

  async function relocate(userId: string, heroId: string, locationKey: string) {
    const previous = process.env.HEXOFLAT_E2E_FIXTURES;
    process.env.HEXOFLAT_E2E_FIXTURES = '1';
    try {
      return (await world.relocateFixture(userId, heroId, { locationKey })) as {
        hero: Place;
        aggregates: { progress: { state: { presence: Place } } };
      };
    } finally {
      if (previous === undefined) delete process.env.HEXOFLAT_E2E_FIXTURES;
      else process.env.HEXOFLAT_E2E_FIXTURES = previous;
    }
  }

  async function recordedAnswers(): Promise<Record<string, unknown>[]> {
    const labels = new Labels();
    const { userId, heroId } = await kit.newPlayer();
    const log: Record<string, unknown>[] = [];
    const answer = async (name: string, sent: Promise<WorldResponse>) => {
      log.push({ name, ...labels.response(await sent) });
    };
    const viewed = async (name: string, view: Promise<unknown>) => {
      log.push({ name, view: labels.projection((await view) as Projection | null) });
    };
    const moved = async (name: string, locationKey: string) => {
      const out = await relocate(userId, heroId, locationKey);
      log.push({
        name,
        hero: labels.place(out.hero),
        presence: labels.place(out.aggregates.progress.state.presence),
      });
    };

    log.push({ name: 'fresh hero', presence: labels.place(await presenceOf(userId, heroId)) });
    await answer('enter camp', send(userId, heroId, 'WORLD_ENTER', { locationKey: 'camping' }));
    await viewed('ensure camp', world.ensure(userId, heroId, 'camping'));
    await answer(
      'step in camp',
      send(userId, heroId, 'WORLD_STEP', { target: await freeStep(userId, heroId) }),
    );
    await answer(
      'refused far step',
      send(userId, heroId, 'WORLD_STEP', { target: { columnIndex: 0, rowIndex: 0 } }),
    );
    await viewed('snapshot camp', world.snapshot(userId, heroId));
    await answer(
      'enter camp again',
      send(userId, heroId, 'WORLD_ENTER', { locationKey: 'camping' }),
    );
    await answer(
      'enter elsewhere',
      send(userId, heroId, 'WORLD_ENTER', { locationKey: 'silesia' }),
    );
    await moved('relocate silesia', 'silesia');
    await answer(
      'step in silesia',
      send(userId, heroId, 'WORLD_STEP', { target: await freeStep(userId, heroId) }),
    );
    await viewed('ensure silesia', world.ensure(userId, heroId, 'silesia'));
    await moved('relocate camp', 'camping');
    await viewed('snapshot camp after return', world.snapshot(userId, heroId));
    await moved('relocate cave', 'cave');
    await answer(
      'step in cave',
      send(userId, heroId, 'WORLD_STEP', { target: await freeStep(userId, heroId) }),
    );
    await viewed('ensure cave', world.ensure(userId, heroId, 'cave'));
    await viewed('snapshot cave', world.snapshot(userId, heroId));
    await answer('reset delves', send(userId, heroId, 'DEV_RESET_DELVES', {}));
    await viewed('snapshot after reset', world.snapshot(userId, heroId));
    log.push({ name: 'stored presence', presence: labels.place(await presenceOf(userId, heroId)) });
    await expectBoardsHoldNoHero({
      heroId,
      expeditionId: await ensureExpedition(kit.db, userId, heroId),
    });
    return log;
  }

  async function expectBoardsHoldNoHero(player: { heroId: string; expeditionId: string }) {
    const rows = await kit.db
      .select({ key: expeditionBlobs.key, data: expeditionBlobs.data })
      .from(expeditionBlobs)
      .where(eq(expeditionBlobs.expeditionId, player.expeditionId));
    const boards = rows.filter(({ key }) => key.startsWith('srv-world:'));
    expect(boards.length).toBeGreaterThan(0);
    for (const { key, data } of boards) {
      const { board } = JSON.parse(data) as { board: { tokens: { id: string; key?: string }[] } };
      const actors = board.tokens.filter(
        (token) => token.id === player.heroId || token.key === HEXOBJECT_KEYS.HERO,
      );
      expect({ key, actors }).toEqual({ key, actors: [] });
    }
  }

  async function expectHeroOnItsBoard(userId: string, heroId: string) {
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const presence = (await presenceOf(userId, heroId)) as Presence;
    const key = `srv-world:${presence.mapId}`;
    const saved = JSON.parse((await readServerDocument(kit.db, expeditionId, key))!) as {
      heroCoordinates: Hex | null;
    };
    await kit.db.transaction(async (tx) => {
      const world = await loadWorldDocument(tx, {
        expeditionId,
        heroId,
        mapId: presence.mapId,
        now: 0,
        presence,
      });
      const spot = heroSpotOf(gameBoardsOf(tx), heroId);
      const active = world?.battle;
      const hero = active && participantById(active, heroId);
      expect(spot?.mapId).toBe(active ? battleBoardMapId(active.id) : presence.mapId);
      expect(spot?.tile.coordinates).toEqual(
        active && hero ? positionOf(active, hero) : presence.coordinates,
      );
    });
    expect(saved.heroCoordinates).toEqual(presence.coordinates);
  }

  it('REQ-HERO-04 every endpoint that answers with the hero position answers as recorded', async () => {
    expect(await recordedAnswers()).toMatchSnapshot();
  });

  it('REQ-HERO-04 the camp place a quest returns to is the camp the hero left', async () => {
    const labels = new Labels();
    const { userId, heroId } = await kit.newPlayer();
    await placeHeroIn(world, userId, heroId, 'camping');
    const { revision } = (await kit.service.snapshot(userId, heroId)).aggregates.inventory!;
    const accept = envelope(heroId, 'QUEST_ACCEPT', { questId: 'seeker-1' }, revision);
    expect((await kit.service.execute(userId, accept)).result).toBe('applied');
    await arriveAtQuestEntrance(kit, world, userId, heroId);
    const before = await presenceOf(userId, heroId);
    const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    const command = envelope(heroId, 'QUEST_ENTER', { questId: 'seeker-1' }, progress.revision, {
      aggregate: 'progress',
    });
    delete (command.command.payload as { revision?: number }).revision;
    const entered = await quests.execute(userId, command);
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const doc = parseQuestRunDoc((await readServerDocument(kit.db, expeditionId, 'srv-quest'))!);
    expect({
      result: entered.result,
      before: labels.place(before),
      camp: labels.place(doc.camp),
      after: labels.place(await presenceOf(userId, heroId)),
    }).toMatchSnapshot();
  });

  it('REQ-HERO-07 gates, a Return Scroll, its portal and a death keep the hero on its board', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const player = { heroId, expeditionId };
    await world.ensure(userId, heroId, CAMP);
    await placeHeroIn(world, userId, heroId, 'silesia');
    await kit.service.grantItem(userId, heroId, HEXOBJECT_KEYS.RETURN_SCROLL, 3, 'dev');
    await rewriteSkills(player);
    const heldNow = async () => {
      const { mapId } = (await presenceOf(userId, heroId))!;
      return readStoredWorld(kit.db, expeditionId, mapId);
    };
    const verify = async (path: string, sent: Promise<WorldResponse>) => {
      const answer = await sent;
      const presence = await presenceOf(userId, heroId);
      const served = (await world.snapshot(userId, heroId)) as Projection;
      expect({ path, result: answer.result, code: answer.code, hero: answer.hero }).toEqual({
        path,
        result: 'applied',
        code: undefined,
        hero: presence,
      });
      expect({ path, served: [served.locationKey, served.mapId, served.heroCoordinates] }).toEqual({
        path,
        served: [presence!.locationKey, presence!.mapId, presence!.coordinates],
      });
      await expectHeroOnItsBoard(userId, heroId);
    };
    const throughGate = async (key: THexobjectKey) => {
      const held = await heldNow();
      const coordinates = standBesideObject(held, key);
      await storeHeroOn(kit.db, player, held);
      return send(userId, heroId, 'WORLD_TRAVEL', { via: { kind: 'gate', coordinates } });
    };
    const startBattle = async () => {
      const held = await heldNow();
      const spot = await freeStep(userId, heroId);
      const tile = held.map.tiles.find(
        ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(spot),
      )!;
      const key = HEXOBJECT_KEYS.SKELETON_PACK;
      putTestToken(held.map, tile, HexObjectFactory.create(fixtureTokenId(key, spot), key));
      tile.isRevealed = true;
      await storeHeroOn(kit.db, player, held);
      await verify(
        'attack',
        send(userId, heroId, 'WORLD_ACTION', {
          coordinates: spot,
          actionType: EHexActionTypeForTests.ATTACK,
          toolKey: HEXOBJECT_KEYS.HAND,
        }),
      );
      await verify('battle start', send(userId, heroId, 'WORLD_BATTLE', { kind: 'start' }));
    };

    await verify('enter silesia', send(userId, heroId, 'WORLD_ENTER', { locationKey: 'silesia' }));
    await verify(
      'step',
      send(userId, heroId, 'WORLD_STEP', { target: await freeStep(userId, heroId) }),
    );
    await verify('gate silesia > camp', throughGate(HEXOBJECT_KEYS.CAMPING_ENTRANCE));
    await verify('gate camp > silesia', throughGate(HEXOBJECT_KEYS.HOMELAND_GATE));
    await verify(
      'scroll open',
      send(userId, heroId, 'WORLD_PORTAL_OPEN', { target: await freeStep(userId, heroId) }),
    );
    await verify('scroll silesia > camp', send(userId, heroId, 'WORLD_PORTAL_ENTER', {}));
    await verify('portal camp > silesia', send(userId, heroId, 'WORLD_PORTAL_ENTER', {}));
    await startBattle();
    const fighting = await heldNow();
    const battle = fighting.battle!;
    for (const creature of participantsOf(battle))
      if (creature.side === 'heroes') setHp(creature, 0);
    battle.outcome = 'defeat';
    battle.phase = 'ended';
    await storeHeroOn(kit.db, player, fighting);
    await verify('death silesia > camp', send(userId, heroId, 'WORLD_BATTLE', { kind: 'close' }));
    expect((await presenceOf(userId, heroId))!.locationKey).toBe(CAMP);
    await expectBoardsHoldNoHero(player);
  });

  async function rewriteSkills({ heroId }: { heroId: string }) {
    await kit.db.transaction(async (tx) => {
      const { progress } = await loadAggregatesForUpdate(tx, heroId, ['progress']);
      const state = structuredClone(progress!.state);
      state.knowledge.skills = { a_crest: 1, a_teleport: 6 };
      await saveAggregate(tx, heroId, 'progress', progress!.revision, state);
    });
  }
});
