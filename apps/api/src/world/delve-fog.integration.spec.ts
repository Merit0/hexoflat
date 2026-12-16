import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createChestContainers } from '@hexoflat/engine/chests/create-chest-containers';
import { contentKey } from '@hexoflat/engine/content/content-keys';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import type { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import { HEXOBJECT_KEYS, type THexobjectKey } from '@hexoflat/engine/registry/hexobjects-registry';
import { squadsSeeing } from '@hexoflat/engine/squads/squad-state';
import type { ClientEngagement } from '@hexoflat/engine/squads/engagement';
import { coordinateKey, getHexNeighbors, hexDistance } from '@hexoflat/engine/utils/hex-utils';
import {
  projectTileForClient,
  projectWorldForClient,
} from '@hexoflat/engine/world/client-projection';
import { FOG_NONE_RECIPE } from '@hexoflat/engine/boards/fog-none-fixtures';
import { runBoardPipeline } from '@hexoflat/engine/boards/pipeline/run-board-pipeline';
import { NO_GEAR } from '@hexoflat/engine/map/hero-fog-test-setup';
import {
  buildServerWorld,
  worldDropContext,
  type ServerWorld,
} from '@hexoflat/engine/world/server-world';
import { ensureExpedition } from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import {
  EHexActionTypeForTests,
  readStoredWorld,
  onHeldMap,
  placeHeroIn,
  serializeWorld,
} from './world-test-support';
import { saveWorldDocument } from './world-documents';
import { WorldService } from './world.service';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { tokenAtHex, tokenIdOn, tokenOn } from '@hexoflat/engine/world/token-commands';
import { servedTop } from '@hexoflat/engine/world/served-tile-test-setup';

const dbAvailable = inject('dbAvailable');

type Hex = { columnIndex: number; rowIndex: number };
type ClientTile = {
  coordinates: Hex;
  isRevealed: boolean;
  hexobject: { id: string; creature?: { visionRange?: number; squad?: unknown } } | null;
};
type ClientWorld = {
  map: { tiles: ClientTile[] };
  engagement: ClientEngagement | null;
};

const same = (a: Hex, b: Hex) => coordinateKey(a) === coordinateKey(b);

describe.skipIf(!dbAvailable)('fog on delve boards (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
  });
  afterAll(async () => {
    await kit.close();
  });

  async function heroInDelve() {
    const { userId, heroId } = await kit.newPlayer();
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    await placeHeroIn(world, userId, heroId, 'cave');
    return { userId, heroId, expeditionId };
  }
  type Player = Awaited<ReturnType<typeof heroInDelve>>;

  async function heldWorld({ userId, heroId, expeditionId }: Player) {
    const { state } = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    const { mapId } = (state as { presence: { mapId: string } }).presence;
    return readStoredWorld(kit.db, expeditionId, mapId);
  }

  async function saveHeld(player: Player, held: ServerWorld) {
    await kit.db.transaction((tx) => saveWorldDocument(tx, player.expeditionId, held));
  }

  async function snapshotOf({ userId, heroId }: Player) {
    return (await world.snapshot(userId, heroId)) as ClientWorld;
  }

  async function send(
    player: Player,
    type: string,
    payload: Record<string, unknown>,
    commandId = randomUUID(),
  ) {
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

  async function withFixtures<T>(enabled: boolean, run: () => Promise<T>): Promise<T> {
    const previous = process.env.HEXOFLAT_E2E_FIXTURES;
    if (enabled) process.env.HEXOFLAT_E2E_FIXTURES = '1';
    else delete process.env.HEXOFLAT_E2E_FIXTURES;
    try {
      return await run();
    } finally {
      if (previous === undefined) delete process.env.HEXOFLAT_E2E_FIXTURES;
      else process.env.HEXOFLAT_E2E_FIXTURES = previous;
    }
  }

  function freeTile(held: ServerWorld, at: Hex): HexTileModel | undefined {
    return held.map.tiles.find(
      (tile) =>
        same(tile.coordinates, at) &&
        tile.terrain === 'ground' &&
        tokenIdOn(held.map, tile) === null &&
        tokenIdOn(held.map, tile, 'COVERED') === null &&
        !tile.exit,
    );
  }

  function hiddenNear(held: ServerWorld, step: number, fromHero: number) {
    const hero = held.heroCoordinates!;
    const [pair] = getHexNeighbors(hero).flatMap((near) =>
      freeTile(held, near)
        ? held.map.tiles
            .filter(
              (tile) =>
                !tile.isRevealed &&
                freeTile(held, tile.coordinates) &&
                hexDistance(tile.coordinates, near) === step &&
                hexDistance(tile.coordinates, hero) === fromHero,
            )
            .map((tile) => ({ near: { ...near }, tile }))
        : [],
    );
    return pair;
  }

  function place(held: ServerWorld, tile: HexTileModel, key: THexobjectKey, guards?: string) {
    putTestToken(
      held.map,
      tile,
      HexObjectFactory.create(held.map.mintTokenId(), key, guards ? { guards } : {}),
    );
    return tokenIdOn(held.map, tile)!;
  }

  function cellOf(client: { map: { tiles: ClientTile[] } }, at: Hex): ClientTile {
    return client.map.tiles.find((tile) => same(tile.coordinates, at))!;
  }

  it.skip('REQ-GEN-FOG-01 an unseen delve hex is a bare fogged cell, a seen hex carries its full data', async () => {
    const player = await heroInDelve();
    const held = await heldWorld(player);
    const { tile: hidden } = hiddenNear(held, 1, 2);
    place(held, hidden, HEXOBJECT_KEYS.LONE_SKELETON);
    await saveHeld(player, held);

    const client = await snapshotOf(player);
    const raw = serializeWorld(await heldWorld(player)).map.tiles;
    expect(raw.some((tile) => !tile.isRevealed && servedTop(tile))).toBe(true);
    raw.forEach((tile, index) => {
      const cell = client.map.tiles[index] as unknown as Record<string, unknown>;
      if (tile.isRevealed || servedTop(tile)?.alwaysVisible) {
        expect(cell).toEqual(projectTileForClient(tile, 'UNFOGGED'));
        return;
      }
      expect(cell.hexobject).toBeNull();
      expect(cell).not.toHaveProperty('hiddenObject');
      expect(cell).not.toHaveProperty('movementBlocked');
    });
    const fogged = cellOf(client, hidden.coordinates);
    expect(fogged).toMatchObject({ isRevealed: false, hexobject: null });
    expect(JSON.stringify(fogged)).not.toMatch(/visionRange|squad/);
  });

  it.skip('REQ-GEN-FOG-02 a step reports FOG_REVEALED with the revealed content, and a reload or reconnect serves the same board', async () => {
    const player = await heroInDelve();
    const held = await heldWorld(player);
    const { near, tile } = hiddenNear(held, 1, 2);
    const squadId = place(held, tile, HEXOBJECT_KEYS.LONE_SKELETON);
    await saveHeld(player, held);

    const stepped = await send(player, 'WORLD_STEP', { target: near });

    expect(stepped.result).toBe('applied');
    const fog = stepped.events.find(({ type }) => type === 'FOG_REVEALED') as {
      payload: { coords: Hex[]; reason: string };
    };
    expect(fog.payload.reason).toBe('step');
    expect(fog.payload.coords).toContainEqual(tile.coordinates);
    const diffTiles = stepped.tileDiffs.map(
      ({ tile: diffTile }) => diffTile as unknown as ClientTile,
    );
    for (const at of fog.payload.coords)
      expect(diffTiles.find(({ coordinates }) => same(coordinates, at))?.isRevealed).toBe(true);
    const revealed = diffTiles.find(({ coordinates }) => same(coordinates, tile.coordinates))!;
    expect(revealed.hexobject?.id).toBe(squadId);
    expect(revealed.hexobject?.creature?.squad).toBeDefined();

    const reloaded = await snapshotOf(player);
    expect(cellOf(reloaded, tile.coordinates)).toEqual(revealed);
    const reconnected = await snapshotOf(player);
    expect(reconnected.map).toEqual(reloaded.map);
    expect(reconnected.engagement).toEqual(reloaded.engagement);
  });

  it.skip('REQ-GEN-FOG-03 a step into the zone of a watcher hidden under fog starts the battle on the server', async () => {
    const player = await heroInDelve();
    const held = await heldWorld(player);
    const { near: target, tile } = hiddenNear(held, 2, 3);
    const watcherId = place(held, tile, contentKey('archer-watch'));
    expect(squadsSeeing(held.map, held.heroCoordinates!)).toEqual([]);
    expect(squadsSeeing(held.map, target)).toHaveLength(1);
    await saveHeld(player, held);

    const commandId = randomUUID();
    const stepped = await send(player, 'WORLD_STEP', { target }, commandId);

    expect(stepped.result).toBe('applied');
    const battleEvents = stepped.events.filter(({ type }) =>
      ['AMBUSH', 'BATTLE_REQUESTED'].includes(type),
    );
    const battleId = (battleEvents[0]?.payload as { battleId?: string })?.battleId;
    expect(battleId).toMatch(/^battle:[0-9a-f]{16}$/);
    expect(battleEvents).toEqual([
      { type: 'AMBUSH', payload: { battleId } },
      { type: 'BATTLE_REQUESTED', payload: { battleId } },
    ]);
    const replay = await send(player, 'WORLD_STEP', { target }, commandId);
    expect(replay.replayed).toBe(true);
    expect(replay.events).toEqual(stepped.events);
    expect(stepped.engagement).toMatchObject({ ambush: true });
    expect(stepped.engagement).not.toHaveProperty('squadId');
    expect(stepped.engagement).not.toHaveProperty('squadIds');
    const stored = await heldWorld(player);
    expect(stored.engagement).toMatchObject({ squadId: watcherId, squadIds: [watcherId] });
    const watcherTile = stored.map.tiles.find((candidate) =>
      same(candidate.coordinates, tile.coordinates),
    )!;
    expect(watcherTile.isRevealed).toBe(false);
    expect((await send(player, 'WORLD_BATTLE', { kind: 'start' })).steps?.[0].battle?.id).toBe(
      battleId,
    );
  });

  it.skip('REQ-GEN-FOG-05 the delve e2e fixtures are refused while e2e fixtures are disabled', async () => {
    const player = await heroInDelve();
    const { userId, heroId } = player;
    const fixtures = [
      { kind: 'find-tokens', key: HEXOBJECT_KEYS.CAVE_EXIT },
      { kind: 'delve-step' },
      { kind: 'delve-step', to: { columnIndex: 0, rowIndex: 0 } },
    ];
    for (const fixture of fixtures)
      await expect(
        withFixtures(false, () => world.worldFixture(userId, heroId, fixture)),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      withFixtures(false, () =>
        world.delveSeedFixture(userId, heroId, { seed: 'delve-boss-on-level-2' }),
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    const found = (await withFixtures(true, () =>
      world.worldFixture(userId, heroId, fixtures[0]),
    )) as { found: { coordinates: Hex }[] };
    expect(found.found).toHaveLength(1);
  });

  it.skip('REQ-HERO-09 the solve-entry-puzzle fixture saves presence from the hero token, and a reload stands the hero on the moved hex', async () => {
    const player = await heroInDelve();
    const { userId, heroId } = player;
    const before = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    const origin = (before.state as { presence: { coordinates: Hex } }).presence.coordinates;

    const solved = (await withFixtures(true, () =>
      world.worldFixture(userId, heroId, { kind: 'solve-entry-puzzle' }),
    )) as {
      coordinates: Hex;
      aggregates: { progress: { revision: number; state: { presence: { coordinates: Hex } } } };
    };
    expect(same(solved.coordinates, origin)).toBe(false);

    const after = (await kit.service.snapshot(userId, heroId)).aggregates.progress!;
    const presence = (after.state as { presence: { coordinates: Hex } }).presence;
    expect(presence.coordinates).toEqual(solved.coordinates);
    expect(solved.aggregates.progress.revision).toBe(after.revision);
    expect(solved.aggregates.progress.state.presence).toEqual(presence);
    const reloaded = (await world.snapshot(userId, heroId)) as { heroCoordinates: Hex };
    expect(reloaded.heroCoordinates).toEqual(solved.coordinates);
  });

  it.skip('REQ-GEN-FOG-06 the entry puzzle board shows the player the same hexes and objects as before G2', async () => {
    const player = await heroInDelve();
    const raw = serializeWorld(await heldWorld(player));
    const before = projectWorldForClient(raw, 'DEV_WHOLE_BOARD').map
      .tiles as unknown as ClientTile[];
    const client = await snapshotOf(player);
    expect(raw.map.tiles.some((tile) => tile.secretPathNumber)).toBe(true);
    raw.map.tiles.forEach((tile, index) => {
      const now = client.map.tiles[index] as unknown as Record<string, unknown>;
      const was = before[index] as unknown as Record<string, unknown>;
      if (tile.isRevealed || servedTop(tile)?.alwaysVisible) {
        expect(now).toEqual(was);
        return;
      }
      for (const field of ['coordinates', 'isRevealed', 'terrain', 'exit', 'imagePath', 'regionId'])
        expect(now[field]).toEqual(was[field]);
      expect(now.isRevealed).toBe(false);
    });
  });

  it('REQ-GEN-FOG-12 an old delve world without a descriptor is projected fogged', async () => {
    const player = await heroInDelve();
    const held = await heldWorld(player);
    const { tile } = hiddenNear(held, 1, 2);
    const hiddenId = place(held, tile, HEXOBJECT_KEYS.LONE_SKELETON);
    held.descriptor = null;
    await saveHeld(player, held);

    const client = await snapshotOf(player);

    expect((await heldWorld(player)).descriptor).toBeNull();
    expect(cellOf(client, tile.coordinates)).toMatchObject({ isRevealed: false, hexobject: null });
    expect(JSON.stringify(client.map)).not.toContain(hiddenId);
    expect(client.map.tiles.every((cell) => cell.isRevealed || cell.hexobject === null)).toBe(true);
  });

  async function heroOnNoneBoard() {
    const player = await heroInDelve();
    const held = await heldWorld(player);
    const { mapId, worldSeed, locationKey } = held;
    const none = buildServerWorld(
      {
        locationKey,
        mapId,
        worldSeed,
        recipe: FOG_NONE_RECIPE,
        heroId: player.heroId,
        sight: NO_GEAR,
      },
      runBoardPipeline(FOG_NONE_RECIPE, {
        boardId: FOG_NONE_RECIPE.id,
        seed: worldSeed,
        params: { tier: 1 },
        game: testGame(),
      }),
    );
    await saveHeld(player, none);
    return player;
  }

  it('REQ-GEN-FOG-07 a NONE board reaches the player with every cell in full, also after reload', async () => {
    const player = await heroOnNoneBoard();

    const entered = await snapshotOf(player);
    const reloaded = await snapshotOf(player);

    const raw = serializeWorld(await heldWorld(player));
    expect(raw.map.tiles.every((tile) => tile.isRevealed)).toBe(true);
    expect(entered.map).toEqual(projectWorldForClient(raw, 'DEV_WHOLE_BOARD').map);
    expect(entered.map.tiles.filter((tile) => tile.hexobject)).toHaveLength(
      raw.map.tiles.filter((tile) => servedTop(tile)).length,
    );
    expect(reloaded.map).toEqual(entered.map);
  });

  it.skip('REQ-GEN-FOG-10 hidden objects stay cut on a NONE board', async () => {
    const player = await heroOnNoneBoard();

    const client = await snapshotOf(player);

    const held = await heldWorld(player);
    const hidden = held.map.tiles.filter((tile) => tokenOn(held.map, tile, 'COVERED'));
    expect(hidden.length).toBeGreaterThan(0);
    expect(client.map.tiles.some((tile) => 'hiddenObject' in tile)).toBe(false);
    for (const tile of hidden) {
      const seen = cellOf(client, tile.coordinates);
      expect(seen.hexobject?.id).toBe(tokenOn(held.map, tile)!.id);
      expect(JSON.stringify(seen)).not.toContain(tokenOn(held.map, tile, 'COVERED')!.hexobjectKey);
    }
  });

  it.each([
    'camping',
    'silesia',
    'silesia-north',
    'silesia-west',
    'silesia-east',
    'silesia-south',
    'cave',
  ])(
    'REQ-GEN-FOG-08 the server serves %s through the characterized player projection',
    async (locationKey) => {
      const { userId, heroId } = await kit.newPlayer();
      const expeditionId = await ensureExpedition(kit.db, userId, heroId);
      await placeHeroIn(world, userId, heroId, locationKey);
      const player = { userId, heroId, expeditionId };

      const client = await snapshotOf(player);

      const raw = serializeWorld(await heldWorld(player));
      expect(raw.locationKey).toBe(locationKey);
      expect(client.map).toEqual(projectWorldForClient(raw, 'PLAYER').map);
    },
  );

  it.skip('REQ-GEN-FOG-11 REQ-BT-04 a guard two hexes away under fog joins the chest battle; the client gets no squad data and its cell stays fogged', async () => {
    const player = await heroInDelve();
    const held = await heldWorld(player);
    const { near: chestAt, tile: guardTile } = hiddenNear(held, 1, 2);
    const chestId = place(held, freeTile(held, chestAt)!, HEXOBJECT_KEYS.CHEST);
    const guardId = place(held, guardTile, HEXOBJECT_KEYS.LONE_SKELETON, chestId);
    createChestContainers(held.map, {
      seed: held.worldSeed,
      sourceId: held.mapId,
      dropContext: worldDropContext(held),
    });
    await saveHeld(player, held);
    expect(cellOf(await snapshotOf(player), guardTile.coordinates).hexobject).toBeNull();

    const opened = await send(player, 'WORLD_ACTION', {
      coordinates: chestAt,
      actionType: EHexActionTypeForTests.OPEN,
      toolKey: HEXOBJECT_KEYS.HAND,
    });

    expect(opened.result).toBe('applied');
    expect(opened.events.map(({ type }) => type)).toContain('BATTLE_REQUESTED');
    const engagement = opened.engagement;
    expect(engagement).toMatchObject({ ambush: true });
    expect(engagement).not.toHaveProperty('squadId');
    expect(engagement).not.toHaveProperty('squadIds');
    expect(engagement).not.toHaveProperty('squads');
    expect(
      opened.tileDiffs.every(
        ({ tile }) => (tile as unknown as ClientTile).hexobject?.id !== guardId,
      ),
    ).toBe(true);

    const reloaded = await snapshotOf(player);
    expect(reloaded.engagement).toEqual(engagement);
    expect(cellOf(reloaded, guardTile.coordinates)).toMatchObject({
      isRevealed: false,
      hexobject: null,
    });

    const fighting = await heldWorld(player);
    expect(fighting.engagement).toMatchObject({ squadId: guardId, squadIds: [guardId] });
    const client = projectWorldForClient(serializeWorld(fighting), 'PLAYER');
    expect(cellOf(client as unknown as ClientWorld, guardTile.coordinates).hexobject).toBeNull();
    expect(JSON.stringify(client.map)).not.toContain(guardId);

    expect((await send(player, 'WORLD_BATTLE', { kind: 'start' })).result).toBe('applied');
    expect((await heldWorld(player)).battle).not.toBeNull();
  });

  it.skip('REQ-CMD-04 battle settlement reports the visible squad removal and withholds the fogged squad removal', async () => {
    const player = await heroInDelve();
    const held = await heldWorld(player);
    const { near: visibleAt, tile: hiddenTile } = hiddenNear(held, 1, 2);
    const visibleTile = freeTile(held, visibleAt)!;
    visibleTile.isRevealed = true;
    const visibleId = place(held, visibleTile, HEXOBJECT_KEYS.SKELETON_PACK);
    const hiddenId = place(held, hiddenTile, HEXOBJECT_KEYS.LONE_SKELETON);
    await saveHeld(player, held);
    expect(cellOf(await snapshotOf(player), hiddenTile.coordinates).hexobject).toBeNull();

    const attack = await send(player, 'WORLD_ACTION', {
      coordinates: visibleAt,
      actionType: EHexActionTypeForTests.ATTACK,
      toolKey: HEXOBJECT_KEYS.HAND,
    });
    expect(attack.result).toBe('applied');
    const engaged = await heldWorld(player);
    engaged.engagement = { ...engaged.engagement!, squadIds: [visibleId, hiddenId] };
    await saveHeld(player, engaged);
    expect((await send(player, 'WORLD_BATTLE', { kind: 'start' })).result).toBe('applied');
    await withFixtures(true, () =>
      world.battleFixture(player.userId, player.heroId, { kind: 'finish', outcome: 'victory' }),
    );

    const commandId = randomUUID();
    const closed = await send(player, 'WORLD_BATTLE', { kind: 'close' }, commandId);
    expect(closed.result).toBe('applied');
    const settled = await heldWorld(player);
    expect(tokenAtHex(settled.map, visibleAt)).toBeNull();
    expect(tokenAtHex(settled.map, hiddenTile.coordinates)).toBeNull();
    expect(closed).toHaveProperty(
      'tokenEvents',
      expect.arrayContaining([
        {
          type: 'TOKEN_REMOVED',
          payload: {
            actor: 'CROUPIER',
            boardId: held.mapId,
            tokenId: visibleId,
            layer: 'TOP',
            at: visibleAt,
          },
        },
      ]),
    );
    expect(JSON.stringify(closed.tokenEvents ?? [])).not.toContain(hiddenId);
    const defeated = { type: 'SQUAD_DEFEATED', payload: {} };
    expect(closed.events.filter(({ type }) => type === defeated.type)).toEqual([defeated]);
    expect(
      closed.steps?.flatMap(({ events }) => events).filter(({ type }) => type === defeated.type),
    ).toEqual([defeated]);
    expect(JSON.stringify([closed.events, closed.steps])).not.toContain(hiddenId);
    const replay = await send(player, 'WORLD_BATTLE', { kind: 'close' }, commandId);
    expect(replay.replayed).toBe(true);
    expect(replay.events).toEqual(closed.events);
  });
});
