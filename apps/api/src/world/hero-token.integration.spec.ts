import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import type { Presence } from '@hexoflat/engine/aggregates/progress-state';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { expeditionBlobs } from '../db/schema';
import {
  ensureExpedition,
  readServerDocument,
  writeServerDocument,
} from '../expedition/expedition-store';
import { createTestKit, type TestKit } from '../player/player-test-kit';
import type { ClientWorldSnapshot } from '@hexoflat/engine/world/server-world';
import {
  onHeldMap,
  readStoredWorld,
  revealedConnector,
  servedHeroCell,
  storeHeroOn,
} from './world-test-support';
import { WorldService, type WorldResponse } from './world.service';
import { tokenIdOn } from '@hexoflat/engine/world/token-commands';
import { isExplored } from '@hexoflat/engine/world/exploration-test-setup';

const dbAvailable = inject('dbAvailable');
const CAMP = 'camping';

type Hex = { columnIndex: number; rowIndex: number };
type Place = { locationKey: string; mapId: string; coordinates: Hex | null } | null;
type Projection = Pick<ClientWorldSnapshot, 'locationKey' | 'boardId' | 'tokens'>;

describe.skipIf(!dbAvailable)('the hero position in API answers (real Postgres)', () => {
  let kit: TestKit;
  let world: WorldService;

  beforeAll(() => {
    kit = createTestKit();
    world = new WorldService(kit.db, kit.heroes);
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
    const tiles = new Map(held.map.cells.map((tile) => [coordinateKey(tile.coordinates), tile]));
    return getHexNeighbors(presence.coordinates!)
      .filter((hex) => {
        const tile = tiles.get(coordinateKey(hex));
        return (
          !!tile &&
          isExplored(held.map, tile.coordinates) &&
          tokenIdOn(held.map, tile) === null &&
          tile.cellType === 'ground' &&
          !tile.mapConnector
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

  async function boardsHoldingHero(expeditionId: string, heroId: string): Promise<string[]> {
    const raw = await readServerDocument(kit.db, expeditionId, 'srv-placement');
    const { boards } = JSON.parse(raw!) as {
      boards: Record<string, Record<string, { id: string }[]>>;
    };
    return Object.entries(boards).flatMap(([mapId, stacks]) =>
      Object.entries(stacks)
        .filter(([, stack]) => stack.some(({ id }) => id === heroId))
        .map(([at]) => `${mapId}@${at}`),
    );
  }

  async function expectHeroOnItsBoard(userId: string, heroId: string) {
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const { mapId, coordinates } = (await presenceOf(userId, heroId)) as Presence;
    expect(await boardsHoldingHero(expeditionId, heroId)).toEqual([
      `${mapId}@${coordinateKey(coordinates)}`,
    ]);
  }

  const heroOf = (served: Projection): Place => ({
    locationKey: served.locationKey,
    mapId: served.boardId,
    coordinates: servedHeroCell(served),
  });

  async function newHeroIn(locationKey: string) {
    const { userId, heroId } = await kit.newPlayer();
    const { hero } = await relocate(userId, heroId, locationKey);
    return { userId, heroId, hero };
  }

  async function savedPlacementOf(userId: string, heroId: string) {
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    return {
      read: async () => (await readServerDocument(kit.db, expeditionId, 'srv-placement'))!,
      write: (raw: string) =>
        kit.db.transaction((tx) => writeServerDocument(tx, expeditionId, 'srv-placement', raw)),
    };
  }

  it('REQ-TOOL-59 a hero saved in placement-v1 before the ring loads and walks', async () => {
    const { userId, heroId, hero } = await newHeroIn(CAMP);
    const { mapId, coordinates } = hero as Presence;
    const placement = await savedPlacementOf(userId, heroId);
    const token = {
      id: heroId,
      hexobjectKey: 'hero',
      groupType: 'hero',
      isInteractable: false,
      collision: 'none',
    };
    const old = JSON.stringify({
      format: 'placement-v1',
      boards: { [mapId]: { [coordinateKey(coordinates)]: [token] } },
    });
    await placement.write(old);

    expect(heroOf((await world.snapshot(userId, heroId)) as Projection)).toEqual(hero);
    const target = await freeStep(userId, heroId);
    expect(await send(userId, heroId, 'WORLD_MOVE_TO', { target })).toMatchObject({
      result: 'applied',
      hero: { coordinates: target },
    });
    await expectHeroOnItsBoard(userId, heroId);
  });

  it('REQ-TOOL-59 a placement-v2 document is refused as an unsupported save and stays', async () => {
    const { userId, heroId } = await newHeroIn(CAMP);
    const placement = await savedPlacementOf(userId, heroId);
    const { format, boards } = JSON.parse(await placement.read()) as {
      format: string;
      boards: Record<string, Record<string, object[]>>;
    };
    expect(format).toBe('placement-v1');
    const leveled = Object.fromEntries(
      Object.entries(boards).map(([mapId, cells]) => [
        mapId,
        Object.fromEntries(
          Object.entries(cells).map(([at, stack]) => [
            at,
            stack.map((token) => ({ level: 'on', token })),
          ]),
        ),
      ]),
    );
    const newer = JSON.stringify({ format: 'placement-v2', boards: leveled });
    await placement.write(newer);

    await expect(world.snapshot(userId, heroId)).rejects.toMatchObject({
      code: 'SAVE_FORMAT_UNSUPPORTED',
    });
    expect(await placement.read()).toBe(newer);
  });

  it('REQ-HERO-04 a fresh hero stands nowhere', async () => {
    const { userId, heroId } = await kit.newPlayer();

    expect(await presenceOf(userId, heroId)).toBeNull();
    expect(await world.ensure(userId, heroId, CAMP)).toMatchObject({ tokens: [] });
  });

  it.each([CAMP, 'silesia', 'cave'] as const)(
    'REQ-HERO-04 every view of %s shows the hero on the cell of its token after a step',
    async (locationKey) => {
      const { userId, heroId } = await newHeroIn(locationKey);
      const target = await freeStep(userId, heroId);

      const stepped = await send(userId, heroId, 'WORLD_MOVE_TO', { target });

      const presence = await presenceOf(userId, heroId);
      const ensured = (await world.ensure(userId, heroId, locationKey)) as Projection;
      const snapshot = (await world.snapshot(userId, heroId)) as Projection;
      expect(presence).toMatchObject({ locationKey, coordinates: target });
      expect(stepped).toMatchObject({ result: 'applied', hero: presence });
      expect(heroOf(ensured)).toEqual(presence);
      expect(heroOf(snapshot)).toEqual(presence);
      await expectHeroOnItsBoard(userId, heroId);
    },
  );

  it('REQ-HERO-04 a refused far step answers with the cell the hero still stands on', async () => {
    const { userId, heroId, hero } = await newHeroIn(CAMP);
    const target = { columnIndex: 0, rowIndex: 0 };

    const refused = await send(userId, heroId, 'WORLD_MOVE_TO', { target });

    expect(refused).toMatchObject({ result: 'rejected', code: 'NO_ROUTE', hero });
    expect(await presenceOf(userId, heroId)).toEqual(hero);
  });

  it('REQ-HERO-04 entering the board the hero stands on keeps its cell', async () => {
    const { userId, heroId, hero } = await newHeroIn(CAMP);

    const entered = await send(userId, heroId, 'WORLD_ENTER', { locationKey: CAMP });

    expect(entered).toMatchObject({ result: 'applied', hero });
  });

  it('REQ-HERO-04 entering another board is refused without a hero position', async () => {
    const { userId, heroId, hero } = await newHeroIn(CAMP);

    const refused = await send(userId, heroId, 'WORLD_ENTER', { locationKey: 'silesia' });

    expect(refused).toMatchObject({ result: 'rejected', code: 'HERO_ELSEWHERE', hero: null });
    expect(await presenceOf(userId, heroId)).toEqual(hero);
  });

  it('REQ-HERO-04 a hero brought back to a board stands on the cell it left', async () => {
    const { userId, heroId } = await newHeroIn(CAMP);
    await send(userId, heroId, 'WORLD_MOVE_TO', { target: await freeStep(userId, heroId) });
    const left = await presenceOf(userId, heroId);
    await relocate(userId, heroId, 'silesia');

    const returned = await relocate(userId, heroId, CAMP);

    expect(returned.hero).toEqual(left);
  });

  it('REQ-HERO-07 steps, edge exits and relocations keep one hero token on the presence board', async () => {
    const { userId, heroId } = await kit.newPlayer();
    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const verify = async (path: string, moving: Promise<{ hero: Place }>) => {
      const { hero } = await moving;
      const presence = await presenceOf(userId, heroId);
      expect({ path, hero }).toEqual({ path, hero: presence });
      const served = (await world.snapshot(userId, heroId)) as Projection;
      expect({
        path,
        served: [served.locationKey, served.boardId, servedHeroCell(served)],
      }).toEqual({
        path,
        served: [presence!.locationKey, presence!.mapId, presence!.coordinates],
      });
      await expectHeroOnItsBoard(userId, heroId);
    };
    const crossEdge = async (side: 'N' | 'W') => {
      const { mapId } = (await presenceOf(userId, heroId))!;
      const held = await readStoredWorld(kit.db, expeditionId, mapId);
      const { exit } = revealedConnector(held, side);
      await storeHeroOn(kit.db, { heroId, expeditionId }, held, exit.coordinates);
      return send(userId, heroId, 'WORLD_TRAVEL', { via: { kind: 'exit' } });
    };

    await verify('enter camp', send(userId, heroId, 'WORLD_ENTER', { locationKey: CAMP }));
    await verify('relocate to silesia', relocate(userId, heroId, 'silesia'));
    await verify(
      'step',
      send(userId, heroId, 'WORLD_MOVE_TO', { target: await freeStep(userId, heroId) }),
    );
    await verify('edge silesia > silesia-west', crossEdge('W'));
    await verify('relocate back to silesia', relocate(userId, heroId, 'silesia'));
    await verify('edge silesia > silesia-north', crossEdge('N'));
    await verify('relocate to the cave', relocate(userId, heroId, 'cave'));
  });

  it('REQ-TOOL-03 REQ-TOOL-04 every load serves both hands once and no saved document names it', async () => {
    const { userId, heroId } = await newHeroIn(CAMP);
    const toolsOnLoad = async () =>
      ((await world.ensure(userId, heroId, CAMP)) as ClientWorldSnapshot).tools;
    const hands = ['weapon', 'shield'].map((slot) => ({
      id: `${heroId}:hand:${slot}`,
      kind: 'hand',
      slot,
    }));

    expect(await toolsOnLoad()).toEqual(hands);
    const target = await freeStep(userId, heroId);
    expect(await send(userId, heroId, 'WORLD_MOVE_TO', { target })).toMatchObject({
      result: 'applied',
    });
    expect(await toolsOnLoad()).toEqual(hands);
    expect(await toolsOnLoad()).toEqual(hands);

    const expeditionId = await ensureExpedition(kit.db, userId, heroId);
    const documents = await kit.db
      .select({ key: expeditionBlobs.key, data: expeditionBlobs.data })
      .from(expeditionBlobs)
      .where(eq(expeditionBlobs.expeditionId, expeditionId));
    const { mapId } = (await presenceOf(userId, heroId))!;
    expect(documents.map(({ key }) => key)).toContain(`srv-world:${mapId}`);
    expect(documents.filter(({ data }) => /"tools"|"hand"/.test(data))).toEqual([]);
    const { aggregates } = await kit.service.snapshot(userId, heroId);
    expect(JSON.stringify(aggregates.progress!.state)).not.toMatch(/"tools"/);
  });
});
