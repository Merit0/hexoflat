import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { HEXOBJECT_KEYS as K } from '@hexoflat/engine/registry/hexobjects-registry';
import { emptyInventoryState } from '@hexoflat/engine/inventory/inventory-state';
import { setAuthToken } from '@/api/auth-token';
import { apiClient, ApiError } from '@/api/client';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useHeroStashStore } from '@/stores/hero-stash-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import type { PlayerCommandResponse, PlayerEnvelope } from '@/services/player/player-socket';
import { inventorySession, resetInventorySession } from './inventory-session';
import { inventoryStateFromStores } from './inventory-bridge';
import { moveItem } from './stash-transfer';
import { generatedQuestBoard } from '@/test-support/generated-quest-board';
import { questBoardProjection } from '@/services/quests/quest-projection';
import { useWorldMapStore } from '@/stores/world-map-store';
import { fakeEnsureWorld, resetFakePlayerServer } from '@/test-support/fake-player-server';
import { useHeroStore } from '@/stores/hero-store';
import { parseBoardSnapshot, reachTreeOf } from '@/services/world/board-snapshot';
import { i18n } from '@/i18n';

vi.mock('@/services/player/expedition-sync', () => ({
  flushExpedition: () => Promise.resolve(),
  onExpeditionTakenOver: () => undefined,
  startExpeditionSync: () => Promise.resolve(),
  stopExpeditionSync: () => undefined,
}));

const sent: PlayerEnvelope[] = [];
let reply: (envelope: PlayerEnvelope) => PlayerCommandResponse | Error;
let takenOver: (() => void) | null = null;
let subscriptionError: Error | undefined;

vi.mock('@/services/player/player-socket', async (importOriginal) => {
  const { PlayerSocketError } =
    await importOriginal<typeof import('@/services/player/player-socket')>();
  class PlayerSocket {
    connected = true;
    onTakenOver(listener: () => void) {
      takenOver = listener;
    }
    connect() {
      return Promise.resolve();
    }
    subscribe(heroId: string) {
      if (subscriptionError) return Promise.reject(subscriptionError);
      const inventory = emptyInventoryState(heroId);
      return Promise.resolve({
        heroId,
        aggregates: {
          inventory: { revision: 0, state: inventory },
          progress: { revision: 0, state: { claimedRewards: [] } },
        },
      });
    }
    send(envelope: PlayerEnvelope) {
      sent.push(envelope);
      const result = reply(envelope);
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    }
    close() {}
  }
  return { PlayerSocket, PlayerSocketError };
});

const {
  startPlayerSession,
  endPlayerSession,
  settleInventorySync,
  claimCampChest,
  sendInventoryCommand,
  sendProgress,
  pushInventoryFixture,
  bindPlayerReach,
} = await import('./inventory-sync');
const { refreshQuestBoard, syncQuestBoard } = await import('@/services/quests/quest-commands');
const { PlayerSocketError } = await import('@/services/player/player-socket');

const HERO = '11111111-1111-4111-8111-111111111111';

function applied(envelope: PlayerEnvelope): PlayerCommandResponse {
  return {
    commandId: envelope.commandId,
    result: 'applied',
    events: [],
    aggregates: { inventory: { revision: envelope.expectedRevision + 1, state: {} } },
  };
}

async function live() {
  setActivePinia(createPinia());
  sent.length = 0;
  reply = applied;
  setAuthToken('token');
  inventorySession.claimedRewards = [];
  expect(await startPlayerSession(HERO)).toBe(true);
  useHeroStore().loadKnowledge();
  useHeroInventoryStore().hydrate();
  return { inventory: useHeroInventoryStore(), stash: useHeroStashStore() };
}

beforeEach(() => {
  subscriptionError = undefined;
  resetFakePlayerServer(HERO);
  vi.spyOn(apiClient, 'post').mockImplementation((path, body) =>
    Promise.resolve(
      path === '/player/world/ensure'
        ? fakeEnsureWorld((body as { locationKey: string }).locationKey)
        : {},
    ),
  );
  vi.spyOn(apiClient, 'get').mockResolvedValue({ quest: null });
  endPlayerSession();
  resetInventorySession();
});

it.each([
  ['MOVE_ITEM', () => sendInventoryCommand('MOVE_ITEM', {})],
  ['AUTO_PLACE_ITEM', () => sendInventoryCommand('AUTO_PLACE_ITEM', {})],
  ['KNOWLEDGE(step)', () => sendProgress('KNOWLEDGE', { action: { kind: 'step' } })],
  [
    'DEV_SET_INVENTORY',
    async () => {
      pushInventoryFixture();
      await settleInventorySync();
    },
  ],
] as const)('REQ-MOVE-45 applies the %s reach to the held board', async (_command, send) => {
  await live();
  const world = useWorldMapStore();
  const initial = parseBoardSnapshot(fakeEnsureWorld('camping'));
  const via = initial.heroCoordinates!;
  const at = { ...via, columnIndex: via.columnIndex + 1 };
  const reach = [{ at, via, steps: 1, cost: 0 }];
  world.swapMap({ kind: 'served', served: initial });
  const presence = { locationKey: initial.locationKey, mapId: initial.boardId, coordinates: via };
  reply = (envelope) => ({
    ...applied(envelope),
    aggregates: { progress: { revision: 1, state: { presence } } },
    revealed: [],
    reach,
  });

  await send();

  expect(world.snapshot?.reach).toEqual(reachTreeOf(reach, via));
});

it('REQ-MOVE-45 rejects a player reach response when the session listener is unbound', async () => {
  await live();
  bindPlayerReach(null);
  const initial = parseBoardSnapshot(fakeEnsureWorld('camping'));
  const presence = {
    locationKey: initial.locationKey,
    mapId: initial.boardId,
    coordinates: initial.heroCoordinates,
  };
  reply = (envelope) => ({
    ...applied(envelope),
    aggregates: { progress: { revision: 1, state: { presence } } },
    revealed: [],
    reach: [],
  });

  await expect(sendInventoryCommand('MOVE_ITEM', {})).rejects.toMatchObject({
    code: 'UNBOUND_PLAYER_REACH_LISTENER',
  });
});

it('REQ-MOVE-45 recovers inventory before handling invalid reach on a revision mismatch', async () => {
  const { inventory } = await live();
  const board = parseBoardSnapshot(fakeEnsureWorld('camping'));
  const banner = vi.spyOn(useHeroToolStore(), 'setActionMessage');
  const inventoryState = { ...emptyInventoryState(HERO), revision: 7 };
  const presence = {
    locationKey: board.locationKey,
    mapId: board.boardId,
    coordinates: board.heroCoordinates,
  };
  reply = (envelope) => ({
    ...applied(envelope),
    aggregates: {
      inventory: { revision: 7, state: inventoryState },
      progress: { revision: 3, state: { presence } },
    },
    revealed: [],
    reach: 'invalid',
  });
  inventory.putToInventory(K.SWORD, 1);

  await settleInventorySync();

  expect(inventory.countItem(K.SWORD)).toBe(0);
  expect(inventorySession.revision).toBe(7);
  expect(inventorySession.status).toBe('offline');
  expect(banner).toHaveBeenNthCalledWith(
    1,
    i18n.global.t('player.sync.restored'),
    null,
    null,
    'warn',
  );
  expect(banner).toHaveBeenNthCalledWith(
    2,
    i18n.global.t('player.sync.offline'),
    null,
    null,
    'warn',
  );
});

describe('player session startup', () => {
  it('does not start without a login token', async () => {
    setActivePinia(createPinia());
    setAuthToken(null);
    expect(await startPlayerSession(HERO)).toBe(false);
    expect(inventorySession.status).toBe('offline');
  });

  it.each([
    ['HTTP connection failure', new TypeError('Failed to fetch'), undefined],
    ['HTTP session conflict', new ApiError(409, '', { code: 'SESSION_TAKEN_OVER' }), undefined],
    ['HTTP damaged save', new ApiError(500, '', { code: 'SAVE_DOCUMENT_INVALID' }), undefined],
    ['WS damaged save', undefined, new PlayerSocketError('SAVE_DOCUMENT_INVALID')],
  ])('keeps the player session offline after %s', async (_label, httpError, wsError) => {
    setActivePinia(createPinia());
    setAuthToken('token');
    subscriptionError = wsError;
    if (httpError) vi.mocked(apiClient.post).mockRejectedValueOnce(httpError);

    expect(await startPlayerSession(HERO)).toBe(false);
    expect(inventorySession.status).toBe('offline');
    const world = useWorldMapStore();
    world.bootstrapWorld();
    expect(world.worldLoadError).toBe('unavailable');
  });

  it.each([
    ['HTTP 409', new ApiError(409, '', { code: 'SAVE_FORMAT_UNSUPPORTED' }), undefined],
    ['WS hero:error', undefined, new PlayerSocketError('SAVE_FORMAT_UNSUPPORTED')],
  ])(
    'REQ-SAVE-26 exposes an unsupported save from %s during world startup',
    async (_label, httpError, wsError) => {
      setActivePinia(createPinia());
      setAuthToken('token');
      subscriptionError = wsError;
      if (httpError) vi.mocked(apiClient.post).mockRejectedValueOnce(httpError);

      expect(await startPlayerSession(HERO)).toBe(false);
      expect(inventorySession.status).toBe('offline');
      const world = useWorldMapStore();
      world.bootstrapWorld();
      expect(world.worldLoadError).toBe('unsupported-save');
      expect(world.map).toBeNull();

      endPlayerSession();
      world.bootstrapWorld();
      expect(world.worldLoadError).toBe('unavailable');
    },
  );
  it('REQ-SAVE-26 retries the WS subscription when the save is available again', async () => {
    setActivePinia(createPinia());
    setAuthToken('token');
    subscriptionError = new PlayerSocketError('SAVE_FORMAT_UNSUPPORTED');
    expect(await startPlayerSession(HERO)).toBe(false);
    const world = useWorldMapStore();
    world.bootstrapWorld();

    subscriptionError = undefined;
    resetFakePlayerServer(HERO);
    vi.mocked(apiClient.post).mockImplementation((_path, body) =>
      Promise.resolve(fakeEnsureWorld((body as { locationKey: string }).locationKey)),
    );
    await world.retryWorldLoad();

    expect(inventorySession.status).toBe('live');
    expect(world.worldLoadError).toBeNull();
    expect(world.snapshot).not.toBeNull();
  });

  it('REQ-SAVE-29 retries a world startup that failed on a damaged save with a new session', async () => {
    setActivePinia(createPinia());
    setAuthToken('token');
    resetFakePlayerServer(HERO);
    vi.mocked(apiClient.post).mockRejectedValueOnce(
      new ApiError(500, '', { code: 'SAVE_DOCUMENT_INVALID' }),
    );
    expect(await startPlayerSession(HERO)).toBe(false);
    const world = useWorldMapStore();
    world.bootstrapWorld();
    expect(world.map).toBeNull();

    vi.mocked(apiClient.post).mockImplementation((_path, body) =>
      Promise.resolve(fakeEnsureWorld((body as { locationKey: string }).locationKey)),
    );
    await world.retryWorldLoad();

    expect(inventorySession.status).toBe('live');
    expect(world.worldLoadError).toBeNull();
    expect(world.snapshot).not.toBeNull();
  });
});

describe('inventory sync with the server', () => {
  it('loads the hero snapshot into the stores and goes live', async () => {
    const { inventory, stash } = await live();
    expect(inventorySession.status).toBe('live');
    expect(inventorySession.heroId).toBe(HERO);
    expect(inventory.items.every((item) => item.key === K.HAND)).toBe(true);
    expect(stash.chests).toBe(0);
  });

  it('sends quest board commands at the progress revision and applies the server quote', async () => {
    await live();
    inventorySession.progressRevision = 11;
    const board = generatedQuestBoard();
    reply = (envelope) => ({
      commandId: envelope.commandId,
      result: 'applied',
      events: [],
      aggregates: {
        progress: {
          revision: envelope.expectedRevision + 1,
          state: {
            questBoard: {
              ...board,
              refreshPrice: envelope.command.type === 'QUEST_BOARD_REFRESH' ? 75 : 50,
            },
          },
        },
      },
    });
    expect(await syncQuestBoard()).toEqual({ ok: true });
    expect(questBoardProjection.value).toEqual(board);
    expect(await refreshQuestBoard(board)).toEqual({ ok: true });
    expect(sent).toMatchObject([
      {
        aggregate: 'progress',
        expectedRevision: 11,
        command: { type: 'QUEST_BOARD_SYNC', payload: { heroId: HERO, revision: 11 } },
      },
      {
        aggregate: 'progress',
        expectedRevision: 12,
        command: {
          type: 'QUEST_BOARD_REFRESH',
          payload: { heroId: HERO, revision: 12, dayId: board.dayId, expectedPrice: 50 },
        },
      },
    ]);
    expect(questBoardProjection.value?.refreshPrice).toBe(75);
    endPlayerSession();
    expect(questBoardProjection.value).toBeNull();
  });

  it('mirrors a local move to the server with the revision it started from, in order', async () => {
    const { inventory } = await live();
    inventory.putToInventory(K.SWORD, 1);
    const index = inventoryStateFromStores(HERO).bag.findIndex((cell) => cell?.key === K.SWORD);
    moveItem({ container: 'bag', index }, { container: 'equip', slot: 'weapon' });
    await settleInventorySync();

    expect(sent.map((e) => e.command.type)).toEqual(['DEV_GRANT_ITEM', 'MOVE_ITEM']);
    expect(sent.map((e) => e.expectedRevision)).toEqual([0, 1]);
    expect(sent[0].command.payload).toMatchObject({ heroId: HERO, key: K.SWORD, amount: 1 });
    expect(sent[1].command.payload).toMatchObject({ heroId: HERO, revision: 1 });
    expect(new Set(sent.map((e) => e.commandId)).size).toBe(2);
  });

  it('sends nothing for a refused local command', async () => {
    await live();
    moveItem({ container: 'bag', index: 0 }, { container: 'stash', index: 0 });
    await settleInventorySync();
    expect(sent).toHaveLength(0);
  });

  it('puts the bag back to the server state when the server does not apply the command', async () => {
    const { inventory } = await live();
    reply = (envelope) => ({
      commandId: envelope.commandId,
      result: 'conflict',
      code: 'REVISION_CONFLICT',
      events: [],
      aggregates: {
        inventory: { revision: 7, state: { ...emptyInventoryState(HERO), revision: 7 } },
        progress: { revision: 3, state: { claimedRewards: ['camp-first-chest'] } },
      },
    });
    inventory.putToInventory(K.SWORD, 1);
    expect(inventory.countItem(K.SWORD)).toBe(1);
    await settleInventorySync();

    expect(inventory.countItem(K.SWORD)).toBe(0);
    expect(inventorySession.revision).toBe(7);
    expect(inventorySession.claimedRewards).toEqual(['camp-first-chest']);
    expect(useHeroToolStore().actionMessage).toBeTruthy();
  });

  it('drops the commands that were waiting behind a refused one', async () => {
    const { inventory } = await live();
    let first = true;
    reply = (envelope) => {
      if (first) {
        first = false;
        return {
          commandId: envelope.commandId,
          result: 'rejected',
          code: 'NOT_ENOUGH',
          events: [],
          aggregates: { inventory: { revision: 0, state: emptyInventoryState(HERO) } },
        };
      }
      return applied(envelope);
    };
    inventory.putToInventory(K.SWORD, 1);
    inventory.putToInventory(K.AXE, 1);
    await settleInventorySync();
    expect(sent).toHaveLength(1);
  });

  it('stops saving and says so when another tab takes the hero over', async () => {
    const { inventory } = await live();
    reply = () => new PlayerSocketError('SESSION_TAKEN_OVER');
    inventory.putToInventory(K.SWORD, 1);
    await settleInventorySync();
    expect(inventorySession.status).toBe('taken-over');
    expect(useHeroToolStore().actionMessage).toBeTruthy();

    sent.length = 0;
    inventory.putToInventory(K.AXE, 1);
    await settleInventorySync();
    expect(sent).toHaveLength(0);
    expect(takenOver).not.toBeNull();
  });

  it('opens the camp chest through the server and applies its answer', async () => {
    const { stash } = await live();
    reply = (envelope) => ({
      commandId: envelope.commandId,
      result: 'applied',
      events: [],
      aggregates: {
        inventory: {
          revision: 1,
          state: {
            ...emptyInventoryState(HERO),
            revision: 1,
            stash: {
              chests: 1,
              cells: emptyInventoryState(HERO).stash.cells.map((cell, i) =>
                i === 0 ? { id: `${HERO}:0`, key: K.SWORD, type: 'tool', amount: 1 } : cell,
              ),
            },
          },
        },
        progress: { revision: 1, state: { claimedRewards: ['camp-first-chest'] } },
      },
    });

    expect(await claimCampChest()).toEqual({ ok: true });
    expect(sent.map((e) => e.command.type)).toEqual(['CLAIM_CAMP_CHEST']);
    expect(stash.chests).toBe(1);
    expect(stash.cells[0]?.key).toBe(K.SWORD);

    sent.length = 0;
    expect(await claimCampChest()).toEqual({ ok: true });
    expect(sent).toHaveLength(0);
  });

  it('reports a refused claim and an offline session', async () => {
    await live();
    reply = (envelope) => ({
      commandId: envelope.commandId,
      result: 'rejected',
      code: 'INVENTORY_STALE',
      events: [],
      aggregates: {},
    });
    expect(await claimCampChest()).toEqual({ ok: false, code: 'INVENTORY_STALE' });

    endPlayerSession();
    expect(await claimCampChest()).toEqual({ ok: false, code: 'OFFLINE' });
  });
});
