import { battleStepsOf } from './world-test-support';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { BOARD_PIPELINE_VERSION } from '@hexoflat/engine/boards/pipeline/run-board-pipeline';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS, type THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { LOCATION_KEYS } from '@hexoflat/engine/registry/location-key';
import { getHexNeighbors, hexDistance } from '@hexoflat/engine/utils/hex-utils';
import type { ProgressState } from '@hexoflat/engine/aggregates/progress-state';
import type { DelvesProjection } from '@hexoflat/engine/delves/delve-projection';
import { carriedDelveKey, grantDelveKey } from '@hexoflat/engine/delves/delve-keys';
import { delveEntranceId } from '@hexoflat/engine/delves/delve-record';
import { expeditionBlobs, itemLedger } from '../db/schema';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import {
  DESCENT,
  EHexActionTypeForTests,
  findStoredWorld,
  onHeldMap,
  placeHeroIn,
  standBesideObject,
  storeHeroOn,
} from './world-test-support';
import { saveWorldDocument } from './world-documents';
import { WorldService, type WorldResponse } from './world.service';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken } from '@hexoflat/engine/world/game-boards-test-setup';
import { tokenAtHex, tokenIdOn, tokenOn } from '@hexoflat/engine/world/token-commands';
import { setHp, participantsOf } from '@hexoflat/engine/battle/participants';
import { battleBoardMapId } from '@hexoflat/engine/battle/battle-field';

const dbAvailable = inject('dbAvailable');

type Hex = { columnIndex: number; rowIndex: number };
type Progress = {
  presence: { locationKey: string; mapId: string; coordinates: Hex };
  health: { current: number };
  knowledge: { current: number };
  delveEntrances: DelvesProjection;
};

type Gate = { location: string; hex: Hex };

const NORTH_GATE: Gate = { location: 'silesia', hex: { columnIndex: 10, rowIndex: 3 } };
const WEST_GATE: Gate = { location: 'silesia-north', hex: { columnIndex: 13, rowIndex: 11 } };
const SOUTH_GATE: Gate = { location: 'silesia-south', hex: { columnIndex: 11, rowIndex: 3 } };
const [NORTH, WEST, SOUTH] = [NORTH_GATE, WEST_GATE, SOUTH_GATE].map(({ location, hex }) =>
  delveEntranceId(location, hex),
);
const same = (a: Hex, b: Hex) => a.columnIndex === b.columnIndex && a.rowIndex === b.rowIndex;

describe.skipIf(!dbAvailable)('delves on the server (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  async function newHero() {
    const { userId, heroId } = await kit.newPlayer();
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    return { userId, heroId, expeditionId };
  }
  type Player = Awaited<ReturnType<typeof newHero>>;

  async function giveDelveKeys(player: Player, ...mapIds: string[]) {
    await kit.db.transaction(async (tx) => {
      const { inventory } = await loadAggregatesForUpdate(tx, player.heroId, ['inventory']);
      const draft = { current: inventory!.state, events: [] };
      for (const mapId of mapIds) expect(grantDelveKey(draft, mapId)).toBe(true);
      await saveAggregate(tx, player.heroId, 'inventory', inventory!.revision, draft.current);
    });
  }

  async function progressOf({ userId, heroId }: Player) {
    const { state } = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return state as Progress;
  }

  async function send(
    player: Player,
    type: string,
    payload: Record<string, unknown>,
    commandId = randomUUID(),
  ): Promise<WorldResponse> {
    const { userId, heroId } = player;
    const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return world.execute(userId, {
      commandId,
      heroId,
      aggregate: 'progress',
      expectedRevision: progress.revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, progress.state) } },
    });
  }

  async function heldWorld(player: Player, mapId?: string) {
    const id = mapId ?? (await progressOf(player)).presence.mapId;
    return findStoredWorld(kit.db, player.expeditionId, id);
  }

  async function saveWorld(
    { expeditionId }: Player,
    held: NonNullable<Awaited<ReturnType<typeof heldWorld>>>,
  ) {
    await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));
  }

  async function standBeside(player: Player, { location, hex: gate }: Gate) {
    await placeHeroIn(world, player.userId, player.heroId, location);
    const surface = (await heldWorld(player))!;
    const tileAt = (hex: Hex) => surface.map.tiles.find((tile) => same(tile.coordinates, hex));
    const stand = getHexNeighbors(gate).find(
      (hex) => tileAt(hex)?.terrain === 'ground' && !tokenAtHex(surface.map, hex),
    )!;
    tileAt(gate)!.isRevealed = true;
    await storeHeroOn(kit.db, player, surface, stand);
    await placeHeroIn(world, player.userId, player.heroId, location);
  }

  async function enterThrough(player: Player, gate: Gate) {
    await standBeside(player, gate);
    return send(player, 'WORLD_TRAVEL', { via: { kind: 'gate', coordinates: gate.hex } });
  }

  async function leave(player: Player) {
    const held = (await heldWorld(player))!;
    const exit = held.map.tiles.find(
      (tile) => tokenOn(held.map, tile)?.hexobjectKey === HEXOBJECT_KEYS.CAVE_EXIT,
    )!;
    return send(player, 'WORLD_TRAVEL', { via: { kind: 'gate', coordinates: exit.coordinates } });
  }

  async function indexOf({ expeditionId }: Player) {
    const raw = await readServerDocument(kit.db, expeditionId, 'srv-index');
    return JSON.parse(raw ?? '{"delves":{}}') as { delves: Record<string, string[]> };
  }

  async function storedProgress({ heroId }: Player) {
    const { progress } = await kit.db.transaction((tx) =>
      loadAggregatesForUpdate(tx, heroId, ['progress']),
    );
    return progress!.state;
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

  async function freeBeside(player: Player): Promise<Hex> {
    const held = (await heldWorld(player))!;
    return getHexNeighbors(held.heroCoordinates!).find((hex) =>
      held.map.tiles.some(
        (tile) =>
          same(tile.coordinates, hex) &&
          tile.terrain === 'ground' &&
          tokenIdOn(held.map, tile) === null,
      ),
    )!;
  }

  async function worldKeys({ expeditionId }: Player) {
    const rows = await kit.db
      .select({ key: expeditionBlobs.key })
      .from(expeditionBlobs)
      .where(eq(expeditionBlobs.expeditionId, expeditionId));
    return rows.map(({ key }) => key).filter((key) => key.startsWith('srv-world:'));
  }

  describe('characterization: the saved cave', () => {
    it.skip('a reload inside a cave restores the same map, the hero hex and the fog', async () => {
      const player = await newHero();
      const entered = await enterThrough(player, NORTH_GATE);
      expect(entered.travel?.locationKey).toBe('cave');
      const target = await freeBeside(player);
      expect((await send(player, 'WORLD_MOVE_TO', { target })).result).toBe('applied');
      const snapshot = (await world.snapshot(player.userId, player.heroId)) as {
        locationKey: string;
        boardId: string;
        heroCoordinates: Hex;
        cells: { kind: 'hidden' | 'revealed' }[];
      };
      expect(snapshot).toMatchObject({
        locationKey: 'cave',
        boardId: entered.hero!.mapId,
        heroCoordinates: target,
      });
      const again = (await world.snapshot(player.userId, player.heroId)) as typeof snapshot;
      expect(again.cells).toEqual(snapshot.cells);
      expect(snapshot.cells.filter(({ kind }) => kind === 'revealed').length).toBeGreaterThan(7);
    });

    it.skip('a saved cave keeps what happened on its tiles', async () => {
      const player = await newHero();
      const entered = await enterThrough(player, NORTH_GATE);
      const spot = await freeBeside(player);
      const held = (await heldWorld(player))!;
      const tile = held.map.tiles.find((candidate) => same(candidate.coordinates, spot))!;
      putTestToken(
        held.map,
        tile,
        HexObjectFactory.create(fixtureTokenId(HEXOBJECT_KEYS.GRAVE, spot), HEXOBJECT_KEYS.GRAVE),
      );
      await saveWorld(player, held);
      const snapshot = (await world.snapshot(player.userId, player.heroId)) as {
        boardId: string;
        cells: { coordinates: Hex; kind: string }[];
      };
      expect(snapshot.boardId).toBe(entered.hero!.mapId);
      expect(snapshot.cells.find(({ coordinates }) => same(coordinates, spot))).not.toHaveProperty(
        'hexobject',
      );
    });
  });

  describe('characterization: an abandoned defeat', () => {
    async function lostBattle() {
      const player = await newHero();
      await kit.service.grantItem(player.userId, player.heroId, HEXOBJECT_KEYS.SWORD, 1, 'dev');
      const entered = await enterThrough(player, NORTH_GATE);
      const spot = await freeBeside(player);
      const held = (await heldWorld(player))!;
      const tile = held.map.tiles.find((candidate) => same(candidate.coordinates, spot))!;
      putTestToken(
        held.map,
        tile,
        HexObjectFactory.create(
          fixtureTokenId(HEXOBJECT_KEYS.SKELETON_PACK, spot),
          HEXOBJECT_KEYS.SKELETON_PACK,
        ),
      );
      tile.isRevealed = true;
      await saveWorld(player, held);
      const attack = await send(player, 'WORLD_ACTION', {
        coordinates: spot,
        actionType: EHexActionTypeForTests.ATTACK,
        toolKey: HEXOBJECT_KEYS.HAND,
      });
      expect(attack.result).toBe('applied');
      expect((await send(player, 'WORLD_BATTLE', { kind: 'start' })).result).toBe('applied');
      const fighting = (await heldWorld(player))!;
      setHp(
        participantsOf(fighting.battle!).find((creature) => creature.side === 'heroes')!,
        0,
      );
      fighting.battle!.outcome = 'defeat';
      fighting.battle!.phase = 'ended';
      await saveWorld(player, fighting);
      return { player, mapId: entered.hero!.mapId };
    }

    it.skip('the next login sends the hero home with one heart and no battle, once', async () => {
      const { player } = await lostBattle();
      await world.settleDefeat(player.userId, player.heroId);
      const progress = await progressOf(player);
      expect(progress.presence.locationKey).toBe('camping');
      expect(progress.health.current).toBe(1);
      const snapshot = (await world.snapshot(player.userId, player.heroId)) as {
        locationKey: string;
        battleView: unknown;
      };
      expect(snapshot).toMatchObject({ locationKey: 'camping', battleView: null });
      await world.settleDefeat(player.userId, player.heroId);
      expect(await progressOf(player)).toEqual(progress);
    });

    it.skip('the level document and its delve are gone after the defeat', async () => {
      const { player, mapId } = await lostBattle();
      await world.settleDefeat(player.userId, player.heroId);
      expect(await worldKeys(player)).not.toContain(`srv-world:${mapId}`);
      expect((await indexOf(player)).delves).toEqual({});
      expect((await progressOf(player)).delveEntrances[NORTH]).toMatchObject({ status: 'CLOSED' });
    });
  });

  describe('REQ-DELVE-003 one record per entrance', () => {
    it.skip('REQ-DELVE-003 two entrances hold two open delves, and each one keeps its own level', async () => {
      const player = await newHero();
      const north = await enterThrough(player, NORTH_GATE);
      const south = await enterThrough(player, SOUTH_GATE);
      const northMap = north.hero!.mapId;
      const southMap = south.hero!.mapId;
      expect(northMap).not.toBe(southMap);
      expect((await indexOf(player)).delves).toEqual({ [NORTH]: [northMap], [SOUTH]: [southMap] });
      const { delveEntrances } = await progressOf(player);
      const level = { number: 1, total: expect.any(Number) as number };
      expect(delveEntrances[NORTH]).toEqual({ status: 'OPEN', recommendedCapacity: 110, level });
      expect(delveEntrances[SOUTH]).toEqual({
        status: 'OPEN',
        recommendedCapacity: 160,
        inside: true,
        fleeUntilDay: 2,
        level,
      });
      expect(delveEntrances[WEST]).toEqual({ status: 'FREE', recommendedCapacity: 130 });
      expect((await enterThrough(player, NORTH_GATE)).hero!.mapId).toBe(northMap);
    });

    it.skip('REQ-DELVE-003 leaving one delve deletes its level and leaves the other one alone', async () => {
      const player = await newHero();
      const north = (await enterThrough(player, NORTH_GATE)).hero!.mapId;
      const south = (await enterThrough(player, SOUTH_GATE)).hero!.mapId;
      expect((await leave(player)).result).toBe('applied');
      expect((await indexOf(player)).delves).toEqual({ [NORTH]: [north] });
      expect(await worldKeys(player)).not.toContain(`srv-world:${south}`);
      expect(await worldKeys(player)).toContain(`srv-world:${north}`);
      expect((await heldWorld(player, north))!.locationKey).toBe('cave');
    });
  });

  describe('REQ-DELVE-004 the transitions of one delve', () => {
    it.skip('REQ-DELVE-004 leaving frees the entrance, puts the hero beside it, and the next entry is a new cave', async () => {
      const player = await newHero();
      for (const gate of [NORTH_GATE, WEST_GATE, SOUTH_GATE]) {
        const first = await enterThrough(player, gate);
        const left = await leave(player);
        expect(left.travel?.locationKey).toBe(gate.location);
        expect(left.events.map(({ type }) => type)).toContain('DELVE_FREED');
        expect(hexDistance((await progressOf(player)).presence.coordinates, gate.hex)).toBe(1);
        expect(await worldKeys(player)).not.toContain(`srv-world:${first.hero!.mapId}`);
        const id = delveEntranceId(gate.location, gate.hex);
        expect((await progressOf(player)).delveEntrances[id].status).toBe('FREE');
        const again = await enterThrough(player, gate);
        expect(again.hero!.mapId).not.toBe(first.hero!.mapId);
        await leave(player);
      }
      expect((await indexOf(player)).delves).toEqual({});
    });

    it.skip('REQ-DELVE-004 a closed entrance refuses the next entry and charges nothing', async () => {
      const player = await newHero();
      await enterThrough(player, NORTH_GATE);
      await rewriteProgress(player, (state) => {
        const record = state.delves!.records[NORTH];
        state.delves!.records[NORTH] = {
          ...record,
          status: 'CLOSED',
          closedUntilDay: 2,
          levels: [],
        };
      });
      const before = await progressOf(player);
      const refused = await enterThrough(player, NORTH_GATE);
      expect(refused).toMatchObject({ result: 'rejected', code: 'DELVE_CLOSED' });
      const after = await progressOf(player);
      expect(after.knowledge.current).toBe(before.knowledge.current);
      expect(after.presence.locationKey).toBe('silesia');
      expect(after.delveEntrances[NORTH]).toEqual({
        status: 'CLOSED',
        closedUntilDay: 2,
        recommendedCapacity: 110,
      });
    });

    it.skip('REQ-DELVE-004 too little Will for the entry price refuses, less than recommended does not', async () => {
      const poor = await newHero();
      await rewriteProgress(poor, (state) => {
        state.knowledge.current = 1;
      });
      expect((await enterThrough(poor, NORTH_GATE)).result).toBe('rejected');
      expect((await indexOf(poor)).delves).toEqual({});
      const weak = await newHero();
      await rewriteProgress(weak, (state) => {
        state.knowledge.current = 2;
      });
      const entered = await enterThrough(weak, SOUTH_GATE);
      expect(entered.travel?.locationKey).toBe('cave');
      expect((await progressOf(weak)).knowledge.current).toBe(0);
    });
  });

  describe('REQ-DELVE-008 a reload inside a level', () => {
    it.skip('REQ-DELVE-008 a new session finds the same level, hex and delve, and builds nothing', async () => {
      const player = await newHero();
      const { mapId } = (await enterThrough(player, NORTH_GATE)).hero!;
      const target = await freeBeside(player);
      await send(player, 'WORLD_MOVE_TO', { target });
      const keys = (await worldKeys(player)).sort();
      await world.settleDefeat(player.userId, player.heroId);
      for (const key of LOCATION_KEYS) await world.ensure(player.userId, player.heroId, key);
      expect(await world.snapshot(player.userId, player.heroId)).toMatchObject({
        locationKey: 'cave',
        boardId: mapId,
        heroCoordinates: target,
      });
      const caves = (await worldKeys(player)).filter((key) => !keys.includes(key));
      for (const key of caves) {
        const held = await heldWorld(player, key.replace('srv-world:', ''));
        expect(held!.locationKey).not.toBe('cave');
      }
      expect((await indexOf(player)).delves).toEqual({ [NORTH]: [mapId] });
    });

    it.skip('REQ-DELVE-008 and REQ-DELVE-014 a lost level frees the entrance and removes its key at the next login', async () => {
      const player = await newHero();
      const { mapId } = (await enterThrough(player, NORTH_GATE)).hero!;
      await giveDelveKeys(player, mapId, 'another-cave');
      await kit.db.delete(expeditionBlobs).where(eq(expeditionBlobs.key, `srv-world:${mapId}`));
      await world.settleDefeat(player.userId, player.heroId);
      await kit.db.transaction(async (tx) => {
        const { inventory } = await loadAggregatesForUpdate(tx, player.heroId, ['inventory']);
        expect(carriedDelveKey(inventory!.state, mapId)).toBeUndefined();
        expect(carriedDelveKey(inventory!.state, 'another-cave')).toBeDefined();
      });
      const progress = await progressOf(player);
      expect(progress.presence.locationKey).toBe('camping');
      expect(progress.delveEntrances[NORTH].status).toBe('FREE');
      expect((await indexOf(player)).delves).toEqual({});
      expect(await world.snapshot(player.userId, player.heroId)).toMatchObject({
        locationKey: 'camping',
      });
    });

    it.skip('REQ-DELVE-008 a level saved by another content version is lost, not rebuilt', async () => {
      const player = await newHero();
      const { mapId } = (await enterThrough(player, NORTH_GATE)).hero!;
      const raw = (await readServerDocument(kit.db, player.expeditionId, `srv-world:${mapId}`))!;
      const stale = { ...(JSON.parse(raw) as object), contentVersion: 1 };
      await kit.db.transaction((tx) =>
        writeServerDocument(tx, player.expeditionId, `srv-world:${mapId}`, JSON.stringify(stale)),
      );
      await world.settleDefeat(player.userId, player.heroId);
      expect((await progressOf(player)).presence.locationKey).toBe('camping');
      expect(await worldKeys(player)).not.toContain(`srv-world:${mapId}`);
    });
  });

  describe('REQ-DELVE-008 the levels of a delve', () => {
    async function passThrough(player: Player, key: THexobjectKey) {
      const held = (await heldWorld(player))!;
      const coordinates = standBesideObject(held, key);
      const gateTile = held.map.tiles.find((tile) => same(tile.coordinates, coordinates));
      const gate = gateTile ? tokenOn(held.map, gateTile) : undefined;
      if (
        key === DESCENT &&
        gate?.groupType === EHexobjectGroup.CONSTRUCTION &&
        gate.construction.isLocked
      )
        await giveDelveKeys(player, held.mapId);
      await storeHeroOn(kit.db, player, held);
      const passed = await send(player, 'WORLD_TRAVEL', { via: { kind: 'gate', coordinates } });
      expect(passed.result).toBe('applied');
      return passed;
    }

    async function giveScroll(player: Player) {
      await kit.service.grantItem(
        player.userId,
        player.heroId,
        HEXOBJECT_KEYS.RETURN_SCROLL,
        1,
        'dev',
      );
      await rewriteProgress(player, (state) => {
        state.knowledge.skills = { a_crest: 1, a_teleport: 6 };
      });
    }

    it.skip('REQ-DELVE-009 a stored camp portal returns to the saved level and hex', async () => {
      const player = await newHero();
      await enterThrough(player, SOUTH_GATE);
      await passThrough(player, DESCENT);
      await giveScroll(player);
      const before = (await progressOf(player)).presence;
      const { delves } = await indexOf(player);
      const target = await freeBeside(player);
      expect((await send(player, 'WORLD_PORTAL_OPEN', { target })).result).toBe('applied');
      const camp = await send(player, 'WORLD_PORTAL_ENTER', {});
      expect(camp.travel?.locationKey).toBe('camping');
      expect((await progressOf(player)).delveEntrances[SOUTH]).toMatchObject({ status: 'OPEN' });
      expect((await indexOf(player)).delves).toEqual(delves);
      expect(await heldWorld(player, before.mapId)).not.toBeNull();

      const back = await send(player, 'WORLD_PORTAL_ENTER', {});
      expect(back.hero).toEqual(before);
      expect((await indexOf(player)).delves).toEqual(delves);
      expect((await storedProgress(player)).portal).toBeNull();
    });

    it.skip('REQ-DELVE-009 a confirmed flee persists the cooldown and consumes the scroll once', async () => {
      const player = await newHero();
      await enterThrough(player, SOUTH_GATE);
      await passThrough(player, DESCENT);
      await giveScroll(player);
      await rewriteProgress(player, (state) => {
        state.health.current = 2.5;
      });
      const map = (await heldWorld(player))!;
      const spot = await freeBeside(player);
      const tile = map.map.tiles.find(({ coordinates }) => same(coordinates, spot))!;
      putTestToken(
        map.map,
        tile,
        HexObjectFactory.create(
          fixtureTokenId(HEXOBJECT_KEYS.SKELETON_PACK, spot),
          HEXOBJECT_KEYS.SKELETON_PACK,
        ),
      );
      tile.isRevealed = true;
      await saveWorld(player, map);
      expect(
        (
          await send(player, 'WORLD_ACTION', {
            coordinates: spot,
            actionType: EHexActionTypeForTests.ATTACK,
            toolKey: HEXOBJECT_KEYS.HAND,
          })
        ).result,
      ).toBe('applied');
      const started = await send(player, 'WORLD_BATTLE', { kind: 'start' });
      const battle = battleStepsOf(started).at(-1)?.battle;
      if (!battle) throw new Error('Expected an active battle');
      const before = await progressOf(player);
      const levels = (await indexOf(player)).delves[SOUTH];
      const closedUntilDay = before.delveEntrances[SOUTH].fleeUntilDay!;
      const payload = { battleId: battle.id, closedUntilDay, expectedMapId: map.mapId };
      const commandId = randomUUID();
      const left = await send(player, 'WORLD_PORTAL_FLEE', payload, commandId);
      expect(left.travel?.locationKey).toBe('camping');
      expect(left.events.find(({ type }) => type === 'DELVE_CLOSED')?.payload).toMatchObject({
        reason: 'FLEE',
        closedUntilDay,
        mapIds: levels,
      });

      const replay = await send(player, 'WORLD_PORTAL_FLEE', payload, commandId);
      expect(replay).toMatchObject({ result: 'applied', replayed: true });
      const after = await progressOf(player);
      expect(after.health).toEqual(before.health);
      expect(after.knowledge.current).toBe(before.knowledge.current - 5);
      expect(after.delveEntrances[SOUTH]).toMatchObject({ status: 'CLOSED', closedUntilDay });
      expect((await indexOf(player)).delves).toEqual({});
      expect(
        (await worldKeys(player)).filter((key) => levels.some((id) => key === `srv-world:${id}`)),
      ).toEqual([]);
      expect(
        await readServerDocument(kit.db, player.expeditionId, battleBoardMapId(battle.id)),
      ).toBeNull();
      const ledger = await kit.db
        .select()
        .from(itemLedger)
        .where(eq(itemLedger.commandId, commandId));
      expect(ledger).toMatchObject([
        { itemKey: HEXOBJECT_KEYS.RETURN_SCROLL, delta: -1, balanceAfter: 0 },
      ]);
    });

    it.skip('REQ-DELVE-008 a reload on level 2 restores level 2 and the hero hex, and level 1 waits', async () => {
      const player = await newHero();
      const first = (await enterThrough(player, SOUTH_GATE)).hero!.mapId;
      const down = await passThrough(player, DESCENT);
      const second = down.hero!.mapId;
      expect(second).not.toBe(first);
      expect(down.events.map(({ type }) => type)).toContain('DELVE_LEVEL_BUILT');
      expect(down.travel?.locationKey).toBe('cave');
      expect(down.touched).toEqual([]);
      expect((await indexOf(player)).delves).toEqual({ [SOUTH]: [first, second] });
      const target = await freeBeside(player);
      expect((await send(player, 'WORLD_MOVE_TO', { target })).result).toBe('applied');
      const keys = (await worldKeys(player)).sort();

      const reloaded = new WorldService(kit.db, kit.heroes);
      await reloaded.settleDefeat(player.userId, player.heroId);
      expect(await reloaded.snapshot(player.userId, player.heroId)).toMatchObject({
        locationKey: 'cave',
        boardId: second,
        heroCoordinates: target,
      });
      expect(await reloaded.ensure(player.userId, player.heroId, 'cave')).toMatchObject({
        boardId: second,
      });
      expect((await worldKeys(player)).sort()).toEqual(keys);
      const { delveEntrances, presence } = await progressOf(player);
      expect(presence).toMatchObject({ mapId: second, coordinates: target });
      expect(delveEntrances[SOUTH]).toMatchObject({ inside: true, level: { number: 2 } });
      expect(delveEntrances[SOUTH].level!.total).toBeGreaterThanOrEqual(4);
    });

    it.skip('REQ-DELVE-008 the entrance and the way up lead back to the saved hexes of their levels', async () => {
      const player = await newHero();
      await enterThrough(player, SOUTH_GATE);
      const down = await passThrough(player, DESCENT);
      const below = down.hero!;
      expect((await enterThrough(player, SOUTH_GATE)).hero).toEqual(below);
      const above = (await heldWorld(player, (await indexOf(player)).delves[SOUTH][0]))!;
      const up = await passThrough(player, HEXOBJECT_KEYS.CAVE_EXIT);
      expect(up.hero).toMatchObject({
        mapId: above.mapId,
        coordinates: above.heroCoordinates,
      });
    });

    it.skip('REQ-DELVE-021 at 0 Will the hero walks up and out, and every level document is gone', async () => {
      const player = await newHero();
      await enterThrough(player, SOUTH_GATE);
      await passThrough(player, DESCENT);
      await passThrough(player, DESCENT);
      const levels = (await indexOf(player)).delves[SOUTH];
      expect(levels).toHaveLength(3);
      await rewriteProgress(player, (state) => {
        state.knowledge.current = 0;
      });
      for (const locationKey of ['cave', 'cave', SOUTH_GATE.location]) {
        const up = await passThrough(player, HEXOBJECT_KEYS.CAVE_EXIT);
        expect(up.travel?.locationKey).toBe(locationKey);
      }
      const after = await progressOf(player);
      expect(after.knowledge.current).toBe(0);
      expect(hexDistance(after.presence.coordinates, SOUTH_GATE.hex)).toBe(1);
      expect((await indexOf(player)).delves).toEqual({});
      const keys = await worldKeys(player);
      for (const mapId of levels) expect(keys).not.toContain(`srv-world:${mapId}`);
    });

    it.skip('REQ-DELVE-004 a descent without Will is refused and builds nothing', async () => {
      const player = await newHero();
      const { mapId } = (await enterThrough(player, SOUTH_GATE)).hero!;
      await rewriteProgress(player, (state) => {
        state.knowledge.current = 1;
      });
      const held = (await heldWorld(player))!;
      const coordinates = standBesideObject(held, DESCENT);
      await storeHeroOn(kit.db, player, held);
      const refused = await send(player, 'WORLD_TRAVEL', { via: { kind: 'gate', coordinates } });
      expect(refused.result).toBe('rejected');
      expect((await indexOf(player)).delves).toEqual({ [SOUTH]: [mapId] });
    });

    it.skip('no answer of a descent carries a seed or the map id of a level not yet built', async () => {
      const player = await newHero();
      await enterThrough(player, SOUTH_GATE);
      const down = await passThrough(player, DESCENT);
      const held = (await heldWorld(player))!;
      const answers = JSON.stringify([
        down,
        await world.snapshot(player.userId, player.heroId),
        (await kit.service.snapshot(player.userId, player.heroId)).aggregates.progress,
      ]);
      const record = (await storedProgress(player)).delves!.records[SOUTH];
      expect(answers).not.toContain(record.seed);
      expect(answers).not.toContain(held.worldSeed);
      expect(answers).not.toContain('"delveRoster"');
      expect(record.levels.slice(2).every(({ mapId }) => mapId === undefined)).toBe(true);
      expect(record.generation?.boards.boss.recipe.version).toBe(
        record.levels.at(-1)?.recipeVersion,
      );
    });
  });

  describe('no path builds a cave except ENTER_DELVE', () => {
    it('the login of a new hero ensures every location and holds no cave', async () => {
      const player = await newHero();
      for (const key of LOCATION_KEYS) {
        const document = await world.ensure(player.userId, player.heroId, key);
        if (key === 'cave') expect(document).toBeNull();
        else expect(document).toMatchObject({ locationKey: key });
      }
      expect(await indexOf(player)).not.toHaveProperty('cave');
      expect(await worldKeys(player)).toHaveLength(LOCATION_KEYS.length - 1);
    });

    it('WORLD_ENTER cannot enter a cave the hero does not stand in', async () => {
      const player = await newHero();
      await placeHeroIn(world, player.userId, player.heroId, 'silesia');
      const before = await worldKeys(player);
      const entered = await send(player, 'WORLD_ENTER', { locationKey: 'cave' });
      expect(entered.result).toBe('rejected');
      expect(await worldKeys(player)).toEqual(before);
    });

    it('REQ-SAVE-07 refuses the shared cave entry of an older index without rewriting it', async () => {
      const player = await newHero();
      await placeHeroIn(world, player.userId, player.heroId, 'silesia');
      const index = await indexOf(player);
      const old = JSON.stringify({ ...index, cave: randomUUID() });
      await kit.db.transaction((tx) =>
        writeServerDocument(tx, player.expeditionId, 'srv-index', old),
      );
      await expect(world.ensure(player.userId, player.heroId, 'silesia')).rejects.toMatchObject({
        code: 'SAVE_FORMAT_UNSUPPORTED',
      });
      expect(await readServerDocument(kit.db, player.expeditionId, 'srv-index')).toBe(old);
    });
  });

  it.skip('no answer of an entry carries the seed of the delve or the secret of the expedition', async () => {
    const player = await newHero();
    const entered = await enterThrough(player, NORTH_GATE);
    const state = await storedProgress(player);
    const held = (await heldWorld(player))!;
    const answers = JSON.stringify([
      entered,
      (await kit.service.snapshot(player.userId, player.heroId)).aggregates.progress,
      await world.snapshot(player.userId, player.heroId),
    ]);
    expect(answers).not.toContain(state.delves!.records[NORTH].seed);
    expect(answers).not.toContain(held.worldSeed);
    expect(state.delves!.records[NORTH].generation?.pipelineVersion).toBe(BOARD_PIPELINE_VERSION);
    expect(answers).not.toContain('"generation"');
    expect(answers).not.toContain('"pipelineVersion"');
    expect(answers).toContain('"recommendedCapacity":110');
  });
});
