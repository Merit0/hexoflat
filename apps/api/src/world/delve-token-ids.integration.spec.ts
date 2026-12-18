import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { drawnTokenId } from '@hexoflat/engine/boards/token-ids';
import { createChestContainers } from '@hexoflat/engine/chests/create-chest-containers';
import { carriedDelveKey } from '@hexoflat/engine/delves/delve-keys';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import type { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { worldDropContext, type ServerWorld } from '@hexoflat/engine/world/server-world';
import { pinDelveSeed } from '@hexoflat/engine/world/world-fixtures';
import { ensureExpedition, readServerDocument } from '../expedition/expedition-store';
import { loadAggregatesForUpdate, saveAggregate } from '../player/aggregate-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import {
  DESCENT,
  EHexActionTypeForTests,
  readStoredWorld,
  onHeldMap,
  placeHeroIn,
  standBesideObject,
  storeHeroOn,
} from './world-test-support';
import { saveWorldDocument } from './world-documents';
import { WorldService, type WorldResponse } from './world.service';
import { putTestToken } from '@hexoflat/engine/world/game-boards-test-setup';
import {
  tokenAtHex,
  tokenIdOn,
  tokenOn,
  tokensOnBoard,
} from '@hexoflat/engine/world/token-commands';
import { participantsOf, setHp } from '@hexoflat/engine/battle/participants';

const dbAvailable = inject('dbAvailable');

type Hex = { columnIndex: number; rowIndex: number };
const SOUTH_GATE = { location: 'silesia-south', hex: { columnIndex: 11, rowIndex: 3 } };
const same = (a: Hex, b: Hex) => coordinateKey(a) === coordinateKey(b);

describe.skipIf(!dbAvailable)('token ids on delve boards (real Postgres)', () => {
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

  async function send(
    player: Player,
    type: string,
    payload: Record<string, unknown>,
  ): Promise<WorldResponse> {
    const { userId, heroId } = player;
    const progress = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return world.execute(userId, {
      commandId: randomUUID(),
      heroId,
      aggregate: 'progress',
      expectedRevision: progress.revision,
      command: { type, payload: { heroId, ...onHeldMap(type, payload, progress.state) } },
    });
  }

  async function heldMapId({ userId, heroId }: Player): Promise<string> {
    const { state } = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    return (state as { presence: { mapId: string } }).presence.mapId;
  }

  async function rawWorld(player: Player, mapId: string) {
    const raw = await readServerDocument(kit.db, player.expeditionId, `srv-world:${mapId}`);
    return JSON.parse(raw!) as { nextTokenSerial?: number };
  }

  async function heldWorld(player: Player): Promise<ServerWorld> {
    return readStoredWorld(kit.db, player.expeditionId, await heldMapId(player));
  }

  async function saveWorld({ expeditionId }: Player, held: ServerWorld) {
    await kit.db.transaction((tx) => saveWorldDocument(tx, expeditionId, held));
  }

  async function enterSouth(player: Player) {
    await placeHeroIn(world, player.userId, player.heroId, SOUTH_GATE.location);
    const surface = await heldWorld(player);
    const tileAt = (hex: Hex) => surface.map.tiles.find((tile) => same(tile.coordinates, hex));
    const stand = getHexNeighbors(SOUTH_GATE.hex).find(
      (hex) => tileAt(hex)?.terrain === 'ground' && !tokenAtHex(surface.map, hex),
    )!;
    tileAt(SOUTH_GATE.hex)!.isRevealed = true;
    await storeHeroOn(kit.db, player, surface, stand);
    await placeHeroIn(world, player.userId, player.heroId, SOUTH_GATE.location);
    const entered = await send(player, 'WORLD_TRAVEL', {
      via: { kind: 'gate', coordinates: SOUTH_GATE.hex },
    });
    expect(entered.result).toBe('applied');
  }

  async function descend(player: Player, prepare: (held: ServerWorld) => void = () => {}) {
    const held = await heldWorld(player);
    const coordinates = standBesideObject(held, DESCENT);
    prepare(held);
    await storeHeroOn(kit.db, player, held);
    return send(player, 'WORLD_TRAVEL', { via: { kind: 'gate', coordinates } });
  }

  async function giveScroll(player: Player) {
    await kit.service.grantItem(
      player.userId,
      player.heroId,
      HEXOBJECT_KEYS.RETURN_SCROLL,
      1,
      'dev',
    );
    await kit.service.snapshot(player.userId, player.heroId);
    await kit.db.transaction(async (tx) => {
      const { progress } = await loadAggregatesForUpdate(tx, player.heroId, ['progress']);
      const state = structuredClone(progress!.state);
      state.knowledge.skills = { a_crest: 1, a_teleport: 6 };
      await saveAggregate(tx, player.heroId, 'progress', progress!.revision, state);
    });
  }

  function freeNear(held: ServerWorld, count: number): HexTileModel[] {
    const near = new Set(getHexNeighbors(held.heroCoordinates!).map(coordinateKey));
    return held.map.tiles
      .filter(
        (tile) =>
          near.has(coordinateKey(tile.coordinates)) &&
          tile.terrain === 'ground' &&
          tokenIdOn(held.map, tile) === null &&
          tokenIdOn(held.map, tile, 'COVERED') === null &&
          !tile.exit,
      )
      .slice(0, count);
  }

  function idAt(held: ServerWorld, at: Hex): string | undefined {
    return tokenAtHex(held.map, at)?.id;
  }

  function idsOf(held: ServerWorld): string[] {
    return tokensOnBoard(held.map).map(({ id }) => id);
  }

  it.skip('REQ-GEN-ID-02 a portal made in play on a delve level gets a unique serial id, and the serial survives a reload', async () => {
    const player = await newHero();
    await enterSouth(player);
    expect((await descend(player)).result).toBe('applied');
    const mapId = await heldMapId(player);
    await giveScroll(player);
    const [first] = freeNear(await heldWorld(player), 1);
    const opened = await send(player, 'WORLD_PORTAL_OPEN', { target: first.coordinates });
    expect(opened.result).toBe('applied');
    expect(idAt(await heldWorld(player), first.coordinates)).toBe(`${mapId}:t1`);
    expect((await rawWorld(player, mapId)).nextTokenSerial).toBe(2);

    expect((await send(player, 'WORLD_PORTAL_ENTER', {})).travel?.locationKey).toBe('camping');
    expect((await send(player, 'WORLD_PORTAL_ENTER', {})).result).toBe('applied');
    world = new WorldService(kit.db, kit.heroes);
    expect(await heldMapId(player)).toBe(mapId);
    await giveScroll(player);
    const back = await heldWorld(player);
    const [second] = freeNear(back, 1);
    const reopened = await send(player, 'WORLD_PORTAL_OPEN', { target: second.coordinates });
    expect(reopened.result).toBe('applied');

    const after = await heldWorld(player);
    expect(idAt(after, second.coordinates)).toBe(`${mapId}:t2`);
    expect(new Set(idsOf(after)).size).toBe(idsOf(after).length);
    expect((await rawWorld(player, mapId)).nextTokenSerial).toBe(3);
  });

  it.skip('REQ-GEN-ID-03 guards, chest container, engagement, battle, delve key and descent resolve with board ids', async () => {
    const player = await newHero();
    await kit.service.grantItem(player.userId, player.heroId, HEXOBJECT_KEYS.SWORD, 1, 'dev');
    await enterSouth(player);
    await kit.db.transaction(async (tx) => {
      const { progress } = await loadAggregatesForUpdate(tx, player.heroId, ['progress']);
      const state = progress && pinDelveSeed(progress.state, 'delve-token-ids-guarded-chest');
      if (!progress || !state) throw new Error('Expected to pin the seed before the first descent');
      await saveAggregate(tx, player.heroId, 'progress', progress.revision, state);
    });
    expect((await descend(player)).result).toBe('applied');
    const held = await heldWorld(player);
    const { mapId } = held;
    for (const id of idsOf(held)) expect(id.startsWith(`${mapId}:`)).toBe(true);
    const [chestTile, guardTile] = freeNear(held, 2);
    const chestId = drawnTokenId(mapId, chestTile.coordinates);
    const guardId = drawnTokenId(mapId, guardTile.coordinates);
    putTestToken(held.map, chestTile, HexObjectFactory.create(chestId, HEXOBJECT_KEYS.CHEST, {}));
    putTestToken(
      held.map,
      guardTile,
      HexObjectFactory.create(guardId, HEXOBJECT_KEYS.LONE_SKELETON, {
        guards: chestId,
      }),
    );
    guardTile.isRevealed = true;
    createChestContainers(held.map, {
      seed: held.worldSeed,
      sourceId: mapId,
      dropContext: worldDropContext(held),
    });
    expect(tokenOn(held.map, chestTile)!.container?.delveKey).toBe(true);
    await saveWorld(player, held);

    const open = { coordinates: chestTile.coordinates, toolKey: HEXOBJECT_KEYS.HAND };
    const guarded = await send(player, 'WORLD_ACTION', {
      ...open,
      actionType: EHexActionTypeForTests.OPEN,
    });
    expect(guarded.result).toBe('applied');
    const requested = guarded.events.find(({ type }) => type === 'BATTLE_REQUESTED');
    const battleId = (requested?.payload as { battleId?: string } | undefined)?.battleId;
    expect(battleId).toMatch(/^battle:[0-9a-f]{16}$/);
    expect(requested?.payload).toEqual({ battleId });
    expect((await heldWorld(player)).engagement).toMatchObject({ squadIds: [guardId] });
    expect((await send(player, 'WORLD_BATTLE', { kind: 'start' })).result).toBe('applied');

    const fighting = await heldWorld(player);
    expect(battleId).toBe(fighting.battle!.id);
    for (const creature of participantsOf(fighting.battle!))
      if (creature.side === 'enemies') setHp(creature, 0);
    fighting.battle!.outcome = 'victory';
    fighting.battle!.phase = 'ended';
    await saveWorld(player, fighting);
    const closed = await send(player, 'WORLD_BATTLE', { kind: 'close' });
    expect(closed.result).toBe('applied');
    expect(closed.events.find(({ type }) => type === 'SQUAD_DEFEATED')?.payload).toEqual({});
    expect(closed.tokenEvents?.find(({ type }) => type === 'TOKEN_REMOVED')?.payload).toMatchObject(
      { tokenId: guardId },
    );

    const looted = await send(player, 'WORLD_ACTION', {
      ...open,
      actionType: EHexActionTypeForTests.OPEN,
    });
    expect(looted.result).toBe('applied');
    expect(looted.events.map(({ type }) => type)).toContain('CONTAINER_OPENED');
    const emptied = await heldWorld(player);
    const emptiedChest = emptied.map.tiles.find((tile) =>
      same(tile.coordinates, chestTile.coordinates),
    );
    expect(emptiedChest ? tokenOn(emptied.map, emptiedChest) : undefined).toMatchObject({
      id: chestId,
      hexobjectKey: HEXOBJECT_KEYS.CHEST_OPEN,
    });
    await kit.db.transaction(async (tx) => {
      const { inventory } = await loadAggregatesForUpdate(tx, player.heroId, ['inventory']);
      expect(carriedDelveKey(inventory!.state, mapId)).toBeDefined();
    });

    const deeper = await descend(player, (level) => {
      const descent = tokenOn(
        level.map,
        level.map.tiles.find((tile) => tokenOn(level.map, tile)?.hexobjectKey === DESCENT)!,
      )!;
      if (descent.groupType === EHexobjectGroup.CONSTRUCTION) descent.construction.isLocked = true;
    });
    expect(deeper.result).toBe('applied');
    const next = await heldWorld(player);
    expect(next.mapId).not.toBe(mapId);
    for (const id of idsOf(next)) expect(id.startsWith(`${next.mapId}:`)).toBe(true);
    expect(idsOf(next).some((id) => idsOf(emptied).includes(id))).toBe(false);
  });

  type SavedToken = { id: string; at: Hex; covered?: true };
  type SavedWorld = { nextTokenSerial?: number; board: { tokens: SavedToken[] } };

  function idsByCell(raw: SavedWorld): Record<string, string[]> {
    const ids: Record<string, string[]> = {};
    for (const { id, at } of raw.board.tokens) (ids[coordinateKey(at)] ??= []).push(id);
    return ids;
  }

  async function stepAside(player: Player) {
    const [free] = freeNear(await heldWorld(player), 1);
    const stepped = await send(player, 'WORLD_MOVE_TO', { target: free.coordinates });
    expect(stepped.result).toBe('applied');
  }

  it.skip('REQ-GEN-ID-06 a level saved in the board-field format keeps its ids and serial', async () => {
    const player = await newHero();
    await enterSouth(player);
    const mapId = await heldMapId(player);
    const fresh = (await rawWorld(player, mapId)) as SavedWorld;
    expect(fresh.nextTokenSerial).toBe(1);
    for (const { id, at, covered } of fresh.board.tokens)
      expect(id).toBe(`${mapId}:${coordinateKey(at)}${covered ? ':covered' : ''}`);
    expect(fresh.board.tokens.some(({ covered }) => covered)).toBe(true);

    const held = await heldWorld(player);
    const [spot] = freeNear(held, 2).slice(1);
    putTestToken(
      held.map,
      spot,
      HexObjectFactory.create(held.map.mintTokenId(), HEXOBJECT_KEYS.ROCK, {}),
    );
    await saveWorld(player, held);
    const before = (await rawWorld(player, mapId)) as SavedWorld;
    expect(idsByCell(before)[coordinateKey(spot.coordinates)]).toEqual([`${mapId}:t1`]);
    expect({ ...idsByCell(before), [coordinateKey(spot.coordinates)]: undefined }).toEqual({
      ...idsByCell(fresh),
      [coordinateKey(spot.coordinates)]: undefined,
    });

    await stepAside(player);
    const after = (await rawWorld(player, mapId)) as SavedWorld;
    expect(after.nextTokenSerial).toBe(2);
    expect(idsByCell(after)).toEqual(idsByCell(before));
  });
});
