import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors, hexDistance } from '@hexoflat/engine/utils/hex-utils';
import { projectWorldForClient } from '@hexoflat/engine/world/client-projection';
import { FOG_NONE_RECIPE } from '@hexoflat/engine/world/fog-none-test-setup';
import { runBoardPipeline } from '@hexoflat/engine/board-setup/pipeline/run-board-pipeline';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import {
  buildServerWorld,
  type ClientWorldSnapshot,
  type ServerWorld,
} from '@hexoflat/engine/world/server-world';
import { ensureExpedition } from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import { readStoredWorld, onHeldMap, placeHeroIn } from './world-test-support';
import { saveWorldDocument } from './world-documents';
import { WorldService } from './world.service';
import { inTestGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { exploredKeysOf, isExplored } from '@hexoflat/engine/world/exploration-test-setup';
import { heroCellOf } from '@hexoflat/engine/world/hero-presence';

const dbAvailable = inject('dbAvailable');

type Hex = { columnIndex: number; rowIndex: number };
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
    return (await world.snapshot(userId, heroId)) as ClientWorldSnapshot;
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
    return held.map.cells.find(
      (tile) =>
        same(tile.coordinates, at) &&
        tile.cellType === 'ground' &&
        tokenIdOn(held.map, tile) === null &&
        !tile.mapConnector,
    );
  }

  function hiddenNear(held: ServerWorld, step: number, fromHero: number) {
    const hero = heroCellOf(held)!;
    const [pair] = getHexNeighbors(hero).flatMap((near) =>
      freeTile(held, near)
        ? held.map.cells
            .filter(
              (tile) =>
                !isExplored(held.map, tile.coordinates) &&
                freeTile(held, tile.coordinates) &&
                hexDistance(tile.coordinates, near) === step &&
                hexDistance(tile.coordinates, hero) === fromHero,
            )
            .map((tile) => ({ near: { ...near }, tile }))
        : [],
    );
    return pair;
  }

  function cellOf(client: Pick<ClientWorldSnapshot, 'cells'>, at: Hex) {
    return client.cells.find((tile) => same(tile.coordinates, at))!;
  }

  it('REQ-GEN-FOG-02 a step reports FOG_REVEALED with the revealed content, and a reload or reconnect serves the same board', async () => {
    const player = await heroInDelve();
    const held = await heldWorld(player);
    const { near, tile } = hiddenNear(held, 1, 2);
    await saveHeld(player, held);

    const stepped = await send(player, 'WORLD_MOVE_TO', { target: near });

    expect(stepped.result).toBe('applied');
    const fog = stepped.events.find(({ type }) => type === 'FOG_REVEALED') as {
      payload: { coords: Hex[]; reason: string };
    };
    expect(fog.payload.reason).toBe('step');
    expect(fog.payload.coords).toContainEqual(tile.coordinates);
    expect(stepped.revealed.map(({ coordinates }) => coordinates)).toEqual(fog.payload.coords);

    const reloaded = await snapshotOf(player);
    expect(stepped.revealed).toContainEqual(cellOf(reloaded, tile.coordinates));
    const reconnected = await snapshotOf(player);
    expect(reconnected.cells).toEqual(reloaded.cells);
    expect(reconnected.engagement).toEqual(reloaded.engagement);
  });

  it('REQ-GEN-FOG-05 the delve e2e fixtures answer only while e2e fixtures are enabled', async () => {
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

  it('REQ-GEN-FOG-12 an old delve world without a descriptor is projected fogged', async () => {
    const player = await heroInDelve();
    const held = await heldWorld(player);
    const { tile } = hiddenNear(held, 1, 2);
    held.descriptor = null;
    await saveHeld(player, held);

    const client = await snapshotOf(player);

    expect((await heldWorld(player)).descriptor).toBeNull();
    expect(cellOf(client, tile.coordinates)).toEqual({
      kind: 'hidden',
      coordinates: tile.coordinates,
    });
  });

  async function heroOnNoneBoard() {
    const player = await heroInDelve();
    const held = await heldWorld(player);
    const { map, worldSeed, locationKey } = held;
    const none = buildServerWorld(
      {
        locationKey,
        worldSeed,
        sight: NO_GEAR,
        background: FOG_NONE_RECIPE.background,
        fogPolicy: 'ALL_REVEALED',
      },
      inTestGame(
        runBoardPipeline(FOG_NONE_RECIPE, {
          boardId: map.id,
          mapId: 'cave',
          seed: worldSeed,
          params: { tier: 1 },
        }),
      ),
    );
    await saveHeld(player, none);
    return player;
  }

  it('REQ-GEN-FOG-07 a NONE board reaches the player with every cell in full, also after reload', async () => {
    const player = await heroOnNoneBoard();

    const entered = await snapshotOf(player);
    const reloaded = await snapshotOf(player);

    const raw = await heldWorld(player);
    expect(exploredKeysOf(raw.map).size).toBe(raw.map.cells.length);
    expect(entered.cells).toEqual(projectWorldForClient(raw, 'DEV_WHOLE_BOARD').cells);
    expect(entered.cells.every(({ kind }) => kind === 'revealed')).toBe(true);
    expect(reloaded.cells).toEqual(entered.cells);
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

      const raw = await heldWorld(player);
      expect(raw.locationKey).toBe(locationKey);
      expect(client.cells).toEqual(projectWorldForClient(raw, 'PLAYER').cells);
    },
  );
});
