import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { Global, Module } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import type { ServerWorld } from '@hexoflat/engine';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import type { DelvesProjection } from '@hexoflat/engine/delves/delve-projection';
import { carriedDelveKey, grantDelveKey } from '@hexoflat/engine/delves/delve-keys';
import {
  currentLevelOf,
  delveEntranceId,
  openDelveLevels,
} from '@hexoflat/engine/delves/delve-record';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS, type THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { journeyOf, journeyTop, type Journey } from '@hexoflat/engine/world/journey';
import { createServerWorld } from '@hexoflat/engine/world/open-board';
import { JwtAuthModule } from '../auth/jwt-auth.module';
import { DB } from '../db/db.module';
import { expeditionBlobs } from '../db/schema';
import {
  deleteServerDocument,
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { PlayerModule } from '../player/player.module';
import {
  DESCENT,
  EHexActionTypeForTests,
  deserializeWorld,
  onHeldMap,
  placeHeroIn,
  serializeWorldDocument,
  standBesideObject,
  storeHeroOn,
} from './world-test-support';
import { readWorldIndex } from './world-index';
import { WorldService, type WorldResponse } from './world.service';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { tokenOn } from '@hexoflat/engine/world/token-commands';
import { teleportHero } from '@hexoflat/engine/world/hero-presence-test-setup';
import { participantsOf, setHp } from '@hexoflat/engine/battle/participants';

const dbAvailable = inject('dbAvailable');

type Hex = { columnIndex: number; rowIndex: number };
type Player = { userId: string; heroId: string; expeditionId: string; worldBoards: Set<string> };
type Served = { locationKey: string; mapId: string; heroCoordinates: Hex };
type Act = () => Promise<WorldResponse | null>;

interface Landing {
  board: string;
  visit: string | null;
  portal: boolean;
  keys: number;
  removed: boolean;
}

const ENTRANCE = { location: 'silesia-south', hex: { columnIndex: 11, rowIndex: 3 } };
const ENTRANCE_ID = delveEntranceId(ENTRANCE.location, ENTRANCE.hex);
const CAMP = 'camping';
const SILESIA = 'silesia';
const CAVE = 'cave';
const { CAMPING_ENTRANCE, CAVE_EXIT, DELVE_EXIT_PORTAL, HOMELAND_GATE } = HEXOBJECT_KEYS;

const same = (a: Hex, b: Hex) => a.columnIndex === b.columnIndex && a.rowIndex === b.rowIndex;

const land = (board: string, visit: string | null, extra: Partial<Landing> = {}): Landing => ({
  board,
  visit,
  portal: false,
  keys: 0,
  removed: false,
  ...extra,
});

describe.skipIf(!dbAvailable)('the journey on the server (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  async function newHero(): Promise<Player> {
    const { userId, heroId } = await kit.newPlayer();
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    return { userId, heroId, expeditionId, worldBoards: new Set() };
  }

  async function send(
    player: Player,
    type: string,
    payload: Record<string, unknown>,
    service = world,
  ): Promise<WorldResponse> {
    const { userId, heroId } = player;
    const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return service.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: progress.revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, progress.state) } },
    });
  }

  async function stored(player: Player) {
    await kit.service.snapshot(player.userId, player.heroId);
    const { progress, inventory } = await kit.db.transaction((tx) =>
      loadAggregatesForUpdate(tx, player.heroId, ['progress', 'inventory']),
    );
    return {
      progress: progress!.state,
      inventory: inventory!.state,
    };
  }

  async function projected(player: Player) {
    const { state } = (await kit.service.snapshot(player.userId, player.heroId)).aggregates
      .progress!;
    return state as { delveEntrances: DelvesProjection };
  }

  async function rewriteProgress(player: Player, change: (state: ProgressState) => void) {
    await kit.service.snapshot(player.userId, player.heroId);
    await kit.db.transaction(async (tx) => {
      const { progress } = await loadAggregatesForUpdate(tx, player.heroId, ['progress']);
      const state = structuredClone(progress!.state);
      change(state);
      await saveAggregate(tx, player.heroId, 'progress', progress!.revision, state);
    });
  }

  async function giveKey(player: Player, mapId: string) {
    await kit.db.transaction(async (tx) => {
      const { inventory } = await loadAggregatesForUpdate(tx, player.heroId, ['inventory']);
      const draft = { current: inventory!.state, events: [] };
      expect(grantDelveKey(draft, mapId)).toBe(true);
      await saveAggregate(tx, player.heroId, 'inventory', inventory!.revision, draft.current);
    });
  }

  async function heldWorld(player: Player, mapId?: string): Promise<ServerWorld> {
    const id = mapId ?? (await stored(player)).progress.presence!.mapId;
    const raw = await readServerDocument(kit.db, player.expeditionId, `srv-world:${id}`);
    return deserializeWorld(JSON.parse(raw!), 0);
  }

  async function saveWorld(player: Player, held: ServerWorld) {
    await kit.db.transaction((tx) =>
      writeServerDocument(
        tx,
        player.expeditionId,
        `srv-world:${held.mapId}`,
        JSON.stringify(serializeWorldDocument(held)),
      ),
    );
  }

  async function moveHero(player: Player, held: ServerWorld, hex?: Hex) {
    if (hex) teleportHero(held, hex);
    await saveWorld(player, held);
    await rewriteProgress(player, (state) => {
      state.presence = { ...state.presence!, coordinates: { ...held.heroCoordinates! } };
    });
  }

  async function boardsOf(player: Player): Promise<Map<string, string>> {
    const rows = await kit.db
      .select({ key: expeditionBlobs.key, data: expeditionBlobs.data })
      .from(expeditionBlobs)
      .where(eq(expeditionBlobs.expeditionId, player.expeditionId));
    return new Map(
      rows
        .filter(({ key }) => key.startsWith('srv-world:'))
        .map(({ data }) => {
          const board = deserializeWorld(JSON.parse(data), 0);
          return [board.mapId, board.owner] as const;
        }),
    );
  }

  async function served(player: Player, service = world): Promise<Served> {
    const { locationKey, mapId, heroCoordinates } = (await service.snapshot(
      player.userId,
      player.heroId,
    )) as Served;
    return { locationKey, mapId, heroCoordinates };
  }

  async function verifyJourney(player: Player, path: string, answer: WorldResponse | null) {
    const { progress } = await stored(player);
    const journey = journeyOf(progress);
    const top = journeyTop(journey);
    const { locationKey, mapId, coordinates } = progress.presence!;
    const index = await readWorldIndex(kit.db, player.expeditionId);
    expect({ path, board: top.board, mapId: top.mapId, cell: top.cell }).toEqual({
      path,
      board: locationKey,
      mapId,
      cell: coordinates,
    });
    expect({ path, ...(await served(player)) }).toEqual({
      path,
      locationKey,
      mapId,
      heroCoordinates: coordinates,
    });
    if (answer)
      expect({ path, hero: answer.hero }).toEqual({
        path,
        hero: { locationKey, mapId, coordinates },
      });

    const boards = await boardsOf(player);
    const open = new Set(Object.values(openDelveLevels(progress.delves)).flat());
    const held = journey.flatMap(({ mapId }) => (mapId ? [mapId] : []));
    expect({ path, missing: held.filter((mapId) => !boards.has(mapId)) }).toEqual({
      path,
      missing: [],
    });
    const orphans = [...boards].filter(([mapId, owner]) => owner === 'VISIT' && !open.has(mapId));
    expect({ path, orphans }).toEqual({ path, orphans: [] });
    const lost = [...player.worldBoards].filter((mapId) => boards.get(mapId) !== 'WORLD');
    expect({ path, lost }).toEqual({ path, lost: [] });
    for (const [mapId, owner] of boards) if (owner === 'WORLD') player.worldBoards.add(mapId);
    expect({ path, delves: index.delves }).toEqual({
      path,
      delves: openDelveLevels(progress.delves),
    });
    return journey;
  }

  function visitOf(progress: ProgressState): string | null {
    const record = progress.delves?.records[ENTRANCE_ID];
    if (!record) return null;
    if (record.status !== 'OPEN') return 'CLOSED';
    return `OPEN ${record.currentLevel}/${record.levels.filter(({ mapId }) => mapId).length}`;
  }

  async function step(player: Player, path: string, act: Act, expected?: Landing) {
    const before = await boardsOf(player);
    const answer = await act();
    if (answer)
      expect({ path, result: answer.result, code: answer.code }).toEqual({
        path,
        result: 'applied',
        code: undefined,
      });
    const journey = await verifyJourney(player, path, answer);
    const after = await boardsOf(player);
    const { progress, inventory } = await stored(player);
    const landed: Landing = {
      board: progress.presence!.locationKey,
      visit: visitOf(progress),
      portal: progress.portal !== null && progress.portal !== undefined,
      keys: inventory.bag.filter((item) => item?.key === HEXOBJECT_KEYS.DELVE_KEY).length,
      removed: [...before.keys()].some((mapId) => !after.has(mapId)),
    };
    if (expected) expect({ path, ...landed }).toEqual({ path, ...expected });
    return journey;
  }

  async function equip(player: Player) {
    await kit.service.grantItem(
      player.userId,
      player.heroId,
      HEXOBJECT_KEYS.RETURN_SCROLL,
      3,
      'dev',
    );
    await kit.service.grantItem(player.userId, player.heroId, HEXOBJECT_KEYS.SWORD, 1, 'dev');
    await rewriteProgress(player, (state) => {
      state.knowledge.skills = { a_crest: 1, a_teleport: 6 };
    });
  }

  async function startOn(locationKey: string): Promise<Player> {
    const player = await newHero();
    await world.ensure(player.userId, player.heroId, CAMP);
    await placeHeroIn(world, player.userId, player.heroId, locationKey);
    await equip(player);
    return player;
  }

  async function startBesideEntrance(): Promise<Player> {
    const player = await startOn(ENTRANCE.location);
    const surface = await heldWorld(player);
    const tileAt = (hex: Hex) => surface.map.tiles.find((tile) => same(tile.coordinates, hex));
    const stand = getHexNeighbors(ENTRANCE.hex).find(
      (hex) => tileAt(hex)?.terrain === 'ground' && tileAt(hex)?.tokenId == null,
    )!;
    tileAt(ENTRANCE.hex)!.isRevealed = true;
    await storeHeroOn(kit.db, player, surface, stand);
    await placeHeroIn(world, player.userId, player.heroId, ENTRANCE.location);
    return player;
  }

  const throughGate =
    (player: Player, key: THexobjectKey): Act =>
    async () => {
      const held = await heldWorld(player);
      const coordinates = standBesideObject(held, key);
      const gateTile = held.map.tiles.find((tile) => same(tile.coordinates, coordinates));
      const gate = gateTile ? tokenOn(held.map, gateTile) : undefined;
      await moveHero(player, held);
      const locked =
        key === DESCENT &&
        gate?.groupType === EHexobjectGroup.CONSTRUCTION &&
        gate.construction.isLocked;
      if (locked && !carriedDelveKey((await stored(player)).inventory, held.mapId))
        await giveKey(player, held.mapId);
      return send(player, 'WORLD_TRAVEL', { via: { kind: 'gate', coordinates } });
    };

  const throughEntrance =
    (player: Player): Act =>
    async () => {
      const held = await heldWorld(player);
      const tileAt = (hex: Hex) => held.map.tiles.find((tile) => same(tile.coordinates, hex));
      teleportHero(
        held,
        getHexNeighbors(ENTRANCE.hex).find(
          (hex) => tileAt(hex)?.terrain === 'ground' && tileAt(hex)?.tokenId == null,
        ),
      );
      tileAt(ENTRANCE.hex)!.isRevealed = true;
      await moveHero(player, held);
      return send(player, 'WORLD_TRAVEL', { via: { kind: 'gate', coordinates: ENTRANCE.hex } });
    };

  const acrossEdge =
    (player: Player, side: 'N' | 'S' | 'W' | 'E'): Act =>
    async () => {
      const held = await heldWorld(player);
      teleportHero(held, held.map.tiles.find((tile) => tile.exit === side)!.coordinates);
      await moveHero(player, held);
      return send(player, 'WORLD_TRAVEL', { via: { kind: 'exit' } });
    };

  async function freeBeside(player: Player): Promise<Hex> {
    const held = await heldWorld(player);
    return getHexNeighbors(held.heroCoordinates!).find((hex) =>
      held.map.tiles.some(
        (tile) =>
          same(tile.coordinates, hex) &&
          tile.terrain === 'ground' &&
          tile.tokenId === null &&
          !tile.exit,
      ),
    )!;
  }

  async function openScroll(player: Player) {
    const opened = await send(player, 'WORLD_PORTAL_OPEN', { target: await freeBeside(player) });
    expect(opened.result).toBe('applied');
  }

  const scrollOut =
    (player: Player): Act =>
    async () => {
      await openScroll(player);
      return send(player, 'WORLD_PORTAL_ENTER', {});
    };

  const portalBack =
    (player: Player): Act =>
    () =>
      send(player, 'WORLD_PORTAL_ENTER', {});

  async function startBattle(player: Player, key: THexobjectKey) {
    const held = await heldWorld(player);
    let spot: Hex;
    if (key === HEXOBJECT_KEYS.BONE_COURT) spot = standBesideObject(held, key);
    else {
      spot = await freeBeside(player);
      const tile = held.map.tiles.find(({ coordinates }) => same(coordinates, spot))!;
      putTestToken(held.map, tile, HexObjectFactory.create(fixtureTokenId(key, spot), key));
      tile.isRevealed = true;
    }
    await moveHero(player, held);
    const attack = await send(player, 'WORLD_ACTION', {
      coordinates: spot,
      actionType: EHexActionTypeForTests.ATTACK,
      toolKey: HEXOBJECT_KEYS.HAND,
    });
    expect(attack.result).toBe('applied');
    const started = await send(player, 'WORLD_BATTLE', { kind: 'start' });
    expect(started.result).toBe('applied');
    return started.steps!.at(-1)!.battle!;
  }

  async function endBattle(player: Player, outcome: 'victory' | 'defeat') {
    const fighting = await heldWorld(player);
    const battle = fighting.battle!;
    const loser = outcome === 'victory' ? 'enemies' : 'heroes';
    for (const creature of participantsOf(battle)) if (creature.side === loser) setHp(creature, 0);
    battle.outcome = outcome;
    battle.phase = 'ended';
    await saveWorld(player, fighting);
    return send(player, 'WORLD_BATTLE', { kind: 'close' });
  }

  const die =
    (player: Player): Act =>
    async () => {
      await startBattle(player, HEXOBJECT_KEYS.SKELETON_PACK);
      return endBattle(player, 'defeat');
    };

  const flee =
    (player: Player): Act =>
    async () => {
      await rewriteProgress(player, (state) => {
        state.health.current = 2.5;
      });
      const battle = await startBattle(player, HEXOBJECT_KEYS.SKELETON_PACK);
      const closedUntilDay = (await projected(player)).delveEntrances[ENTRANCE_ID].fleeUntilDay!;
      return send(player, 'WORLD_PORTAL_FLEE', { battleId: battle.id, closedUntilDay });
    };

  const reload =
    (player: Player): Act =>
    async () => {
      const reloaded = new WorldService(kit.db, kit.heroes);
      await reloaded.settleDefeat(player.userId, player.heroId);
      await reloaded.snapshot(player.userId, player.heroId);
      return null;
    };

  const loseLevel =
    (player: Player): Act =>
    async () => {
      const { mapId } = (await stored(player)).progress.presence!;
      await kit.db.transaction((tx) =>
        deleteServerDocument(tx, player.expeditionId, `srv-world:${mapId}`),
      );
      await world.settleDefeat(player.userId, player.heroId);
      return null;
    };

  async function holdKey(player: Player) {
    await giveKey(player, (await stored(player)).progress.presence!.mapId);
  }

  async function descended(key = false): Promise<Player> {
    const player = await startBesideEntrance();
    await step(player, 'enter level 0', throughEntrance(player), land(CAVE, 'OPEN 0/1'));
    await step(player, 'descend fresh 0 > 1', throughGate(player, DESCENT), land(CAVE, 'OPEN 1/2'));
    if (key) await holdKey(player);
    return player;
  }

  async function bossBeaten(): Promise<Player> {
    const player = await descended();
    const levelKind = async () =>
      currentLevelOf((await stored(player)).progress.delves!.records[ENTRANCE_ID]).kind;
    while ((await levelKind()) !== 'boss') {
      await rewriteProgress(player, (state) => {
        state.knowledge.current = 50;
      });
      await step(player, 'descend to the boss', throughGate(player, DESCENT));
    }
    await startBattle(player, HEXOBJECT_KEYS.BONE_COURT);
    await step(player, 'boss victory', () => endBattle(player, 'victory'));
    return player;
  }

  describe('REQ-JR-02 the top of the journey is the board the server serves, and no visit board outlives its visit', () => {
    it('REQ-JR-02 surface: gates, edge exits, a Return Scroll there and back, death', async () => {
      const p = await startOn(SILESIA);
      await step(p, 'gate silesia > camp', throughGate(p, CAMPING_ENTRANCE), land(CAMP, null));
      await step(p, 'gate camp > silesia', throughGate(p, HOMELAND_GATE), land(SILESIA, null));
      await step(p, 'edge silesia > east', acrossEdge(p, 'E'), land('silesia-east', null));
      await step(p, 'edge east > silesia', acrossEdge(p, 'W'), land(SILESIA, null));
      await step(p, 'scroll silesia > camp', scrollOut(p), land(CAMP, null, { portal: true }));
      await step(p, 'portal camp > silesia', portalBack(p), land(SILESIA, null));
      await step(p, 'death silesia > camp', die(p), land(CAMP, null));
      await step(p, 'death camp > camp', die(p), land(CAMP, null));
    });

    it('REQ-JR-02 visit: enter, descend, level up, leave, enter again', async () => {
      const p = await startBesideEntrance();
      await step(p, 'enter level 0', throughEntrance(p), land(CAVE, 'OPEN 0/1'));
      await step(p, 'entered level 0', reload(p), land(CAVE, 'OPEN 0/1'));
      await step(p, 'descend fresh 0 > 1', throughGate(p, DESCENT), land(CAVE, 'OPEN 1/2'));
      await step(p, 'level up 1 > 0', throughGate(p, CAVE_EXIT), land(CAVE, 'OPEN 0/2'));
      await step(p, 'descend built 0 > 1', throughGate(p, DESCENT), land(CAVE, 'OPEN 1/2'));
      await step(p, 'reload mid-visit', reload(p), land(CAVE, 'OPEN 1/2'));
      await step(p, 'level up 1 > 0 again', throughGate(p, CAVE_EXIT), land(CAVE, 'OPEN 0/2'));
      await step(
        p,
        'visit exit 0 > entrance board',
        throughGate(p, CAVE_EXIT),
        land(ENTRANCE.location, null, { removed: true }),
      );
      await step(p, 'enter again after leaving', throughEntrance(p), land(CAVE, 'OPEN 0/1'));
    });

    it('REQ-JR-02 Return Scroll out of a visit and back through the camp portal', async () => {
      const p = await descended();
      await step(
        p,
        'scroll level 1 > camp',
        scrollOut(p),
        land(CAMP, 'OPEN 1/2', { portal: true }),
      );
      await step(
        p,
        'reload in camp after teleport out',
        reload(p),
        land(CAMP, 'OPEN 1/2', { portal: true }),
      );
      await step(p, 'portal camp > level 1', portalBack(p), land(CAVE, 'OPEN 1/2'));
    });

    it('REQ-JR-02 teleported out, walked away from the camp portal, entered again', async () => {
      const p = await descended();
      await step(
        p,
        'scroll level 1 > camp',
        scrollOut(p),
        land(CAMP, 'OPEN 1/2', { portal: true }),
      );
      await step(
        p,
        'gate camp > silesia closes the portal',
        throughGate(p, HOMELAND_GATE),
        land(SILESIA, 'OPEN 1/2'),
      );
      await step(
        p,
        'edge silesia > south',
        acrossEdge(p, 'S'),
        land(ENTRANCE.location, 'OPEN 1/2'),
      );
      await step(p, 'entrance resumes level 1', throughEntrance(p), land(CAVE, 'OPEN 1/2'));
    });

    it('REQ-JR-02 boss victory: the exit portal', async () => {
      const p = await bossBeaten();
      await step(
        p,
        'boss portal > entrance board',
        throughGate(p, DELVE_EXIT_PORTAL),
        land(ENTRANCE.location, 'CLOSED', { removed: true }),
      );
    });

    it('REQ-JR-02 boss victory: a Return Scroll', async () => {
      const p = await bossBeaten();
      await step(
        p,
        'scroll after boss > camp',
        scrollOut(p),
        land(CAMP, 'CLOSED', { removed: true }),
      );
    });

    it('REQ-JR-02 flee from a battle in a visit', async () => {
      const p = await descended(true);
      await step(
        p,
        'flee level 1 > camp, key held',
        flee(p),
        land(CAMP, 'CLOSED', { removed: true }),
      );
    });

    it('REQ-JR-02 death in a visit with a Return Scroll portal open', async () => {
      const p = await descended(true);
      await openScroll(p);
      await step(
        p,
        'death level 1 > camp, portal open, key held',
        die(p),
        land(CAMP, 'CLOSED', { removed: true }),
      );
    });

    it('REQ-JR-02 death in the camp after a teleport out of a visit', async () => {
      const p = await descended(true);
      const held = { keys: 1 };
      await step(
        p,
        'scroll level 1 > camp, key held',
        scrollOut(p),
        land(CAMP, 'OPEN 1/2', { ...held, portal: true }),
      );
      await step(p, 'death camp > camp, visit open', die(p), land(CAMP, 'OPEN 1/2', held));
      await step(
        p,
        'gate camp > silesia after death',
        throughGate(p, HOMELAND_GATE),
        land(SILESIA, 'OPEN 1/2', held),
      );
      await step(
        p,
        'edge silesia > south',
        acrossEdge(p, 'S'),
        land(ENTRANCE.location, 'OPEN 1/2', held),
      );
      await step(
        p,
        'entrance resumes level 1 after death in camp',
        throughEntrance(p),
        land(CAVE, 'OPEN 1/2', held),
      );
    });

    it('REQ-JR-02 a level whose document is lost sends the hero to the camp', async () => {
      const p = await descended();
      await step(p, 'lost level 1 > camp', loseLevel(p), land(CAMP, null, { removed: true }));
    });

    it('REQ-JR-02 the way up of a level that belongs to no visit', async () => {
      const p = await startOn(SILESIA);
      const orphan = createServerWorld(
        CAVE,
        randomUUID(),
        'orphan-seed',
        p.heroId,
        { equip: {} },
        testGame(),
      );
      await saveWorld(p, orphan);
      await rewriteProgress(p, (state) => {
        state.presence = {
          ...state.presence!,
          locationKey: CAVE,
          mapId: orphan.mapId,
          coordinates: { ...orphan.heroCoordinates! },
        };
      });
      await step(
        p,
        'orphan level up > silesia',
        throughGate(p, CAVE_EXIT),
        land(SILESIA, null, { removed: true }),
      );
    });
  });

  describe('REQ-JR-03 a reload keeps the board, the cell and the journey', () => {
    async function remembered(player: Player) {
      return { journey: journeyOf((await stored(player)).progress), board: await served(player) };
    }

    async function verifyReloaded(player: Player, before: { journey: Journey; board: Served }) {
      const reloaded = new WorldService(kit.db, kit.heroes);
      await reloaded.settleDefeat(player.userId, player.heroId);
      expect(await served(player, reloaded)).toEqual(before.board);
      expect(journeyOf((await stored(player)).progress)).toEqual(before.journey);
      return reloaded;
    }

    it('REQ-JR-03 a new service in the middle of a visit serves the same level, cell and journey', async () => {
      const player = await descended();
      const target = await freeBeside(player);
      expect((await send(player, 'WORLD_STEP', { target })).result).toBe('applied');
      const before = await remembered(player);
      expect(before.board.heroCoordinates).toEqual(target);
      expect(before.journey).toHaveLength(4);
      await verifyReloaded(player, before);
    });

    it('REQ-JR-03 a new service after a teleport out serves the camp and the portal still leads to the level', async () => {
      const player = await descended();
      const level = await served(player);
      await step(player, 'scroll level 1 > camp', scrollOut(player));
      const before = await remembered(player);
      expect(before.board.locationKey).toBe(CAMP);
      const reloaded = await verifyReloaded(player, before);
      const back = await send(player, 'WORLD_PORTAL_ENTER', {}, reloaded);
      expect(back.hero).toEqual({
        locationKey: level.locationKey,
        mapId: level.mapId,
        coordinates: level.heroCoordinates,
      });
    });
  });

  describe('REQ-JR-03 a socket reconnect keeps the board, the cell and the journey', () => {
    let app: NestFastifyApplication;
    let jwt: JwtService;
    let url: string;
    const clients: ClientSocket[] = [];

    beforeAll(async () => {
      @Global()
      @Module({ providers: [{ provide: DB, useValue: kit.db }], exports: [DB] })
      class TestDbModule {}
      const moduleRef = await Test.createTestingModule({
        imports: [TestDbModule, JwtAuthModule, PlayerModule],
      }).compile();
      app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
      app.useWebSocketAdapter(new IoAdapter(app));
      await app.init();
      await app.listen(0);
      jwt = moduleRef.get(JwtService);
      const address = app.getHttpServer().address();
      url = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
    });
    afterAll(async () => {
      for (const client of clients) client.close();
      await app.close();
    });

    function waitFor<T>(socket: ClientSocket, event: string): Promise<T> {
      return new Promise((resolve) => socket.once(event, (payload: T) => resolve(payload)));
    }

    async function subscribe(player: Player) {
      const token = await jwt.signAsync({ sub: player.userId, tokenVersion: 0 });
      const client = io(`${url}/player`, {
        transports: ['websocket'],
        forceNew: true,
        auth: { token },
      });
      clients.push(client);
      await waitFor(client, 'connect');
      const snapshot = waitFor<{ aggregates: { progress: { state: { presence: unknown } } } }>(
        client,
        'hero:snapshot',
      );
      client.emit('hero:subscribe', { heroId: player.heroId });
      const { presence } = (await snapshot).aggregates.progress.state;
      return { client, presence };
    }

    async function reconnect(player: Player) {
      const first = await subscribe(player);
      const before = {
        journey: journeyOf((await stored(player)).progress),
        board: await served(player),
      };
      first.client.close();
      const second = await subscribe(player);
      expect(second.presence).toEqual(first.presence);
      expect(second.presence).toEqual({
        locationKey: before.board.locationKey,
        mapId: before.board.mapId,
        coordinates: before.board.heroCoordinates,
      });
      expect(await served(player)).toEqual(before.board);
      expect(journeyOf((await stored(player)).progress)).toEqual(before.journey);
      second.client.close();
    }

    it('REQ-JR-03 a reconnect in the middle of a visit', async () => {
      await reconnect(await descended());
    });

    it('REQ-JR-03 a reconnect in the camp after a teleport out of a visit', async () => {
      const player = await descended();
      await step(
        player,
        'scroll level 1 > camp',
        scrollOut(player),
        land(CAMP, 'OPEN 1/2', { portal: true }),
      );
      await reconnect(player);
    });
  });
});
