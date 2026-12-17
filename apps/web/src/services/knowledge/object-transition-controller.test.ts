import { showFakeHeroAt } from '@/test-support/fake-session';
import { describe, expect, it, vi } from 'vitest';
import { createApp, h } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HexMapBuilder } from '@hexoflat/engine/map/builders/hex-map-builder';
import { HEXOBJECT_KEYS as K } from '@hexoflat/engine/registry/hexobjects-registry';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import ActionAlertBanner from '@/a-game-scenes/map-scene/components/action-alert-banner.vue';
import ToolHexTile from '@/a-game-scenes/map-scene/components/tool-hex-tile.vue';
import { i18n } from '@/i18n';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { enterQuestDestination, runObjectTransition } from './object-transition-controller';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const coordinates = { columnIndex: 1, rowIndex: 2 };

describe('destination interaction lifetime', () => {
  it('reports successful quest entry through the ordinary hex action result', async () => {
    const events = await enterQuestDestination(
      {
        isCurrent: () => true,
        ensurePresence: () => Promise.resolve(true),
        send: () => Promise.resolve({ ok: true, events: [{ type: 'QUEST_RESUMED', payload: {} }] }),
        refusalText: (reason) => reason,
      },
      coordinates,
      EHexActionType.OPEN,
    );
    expect(events.map((event) => event.type)).toEqual(['QUEST_RESUMED', 'HEX_ACTION_STARTED']);
  });

  it('blocks repeated entry for a hero/map while allowing another hero', async () => {
    const wait = deferred<string>();
    const execute = vi.fn(() => wait.promise);
    const first = runObjectTransition('hero:map', execute, () => 'ignored');
    expect(await runObjectTransition('hero:map', execute, () => 'ignored')).toBe('ignored');
    expect(
      await runObjectTransition(
        'other:map',
        () => Promise.resolve('other'),
        () => 'ignored',
      ),
    ).toBe('other');
    expect(execute).toHaveBeenCalledTimes(1);
    wait.resolve('entered');
    expect(await first).toBe('entered');
    expect(
      await runObjectTransition(
        'hero:map',
        () => Promise.resolve('again'),
        () => 'ignored',
      ),
    ).toBe('again');
  });

  it('releases the guard after a transport exception so entry can be retried', async () => {
    await expect(
      runObjectTransition(
        'retry:map',
        () => Promise.reject(new Error('offline')),
        () => false,
      ),
    ).rejects.toThrow('offline');
    expect(
      await runObjectTransition(
        'retry:map',
        () => Promise.resolve(true),
        () => false,
      ),
    ).toBe(true);
  });

  it('does not send quest entry when the map changes during presence synchronization', async () => {
    const presence = deferred<boolean>();
    let current = true;
    const send = vi.fn(() => Promise.resolve({ ok: true as const, events: [] }));
    const result = enterQuestDestination(
      {
        isCurrent: () => current,
        ensurePresence: () => presence.promise,
        send,
        refusalText: (reason) => reason,
      },
      coordinates,
      EHexActionType.OPEN,
    );
    current = false;
    presence.resolve(true);
    expect(await result).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it('translates an authoritative quest refusal into the common action warning', async () => {
    const events = await enterQuestDestination(
      {
        isCurrent: () => true,
        ensurePresence: () => Promise.resolve(true),
        send: () => Promise.resolve({ ok: false, code: 'NOT_ACTIVE', events: [] }),
        refusalText: (reason) => `translated:${reason}`,
      },
      coordinates,
      EHexActionType.OPEN,
    );
    expect(events).toEqual([
      {
        type: 'HEX_ACTION_START_REJECTED',
        payload: { coordinates, actionType: EHexActionType.OPEN, message: 'translated:NOT_ACTIVE' },
      },
    ]);
  });

  it('ignores warning events from a quest response belonging to a previous map', async () => {
    const answer = deferred<{ ok: false; code: string; events: [] }>();
    let current = true;
    const send = vi.fn(() => answer.promise);
    const result = enterQuestDestination(
      {
        isCurrent: () => current,
        ensurePresence: () => Promise.resolve(true),
        send,
        refusalText: (reason) => reason,
      },
      coordinates,
      EHexActionType.OPEN,
    );
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    current = false;
    answer.resolve({ ok: false, code: 'OFFLINE', events: [] });
    expect(await result).toEqual([]);
  });
});

it('REQ-TOOL-WEAR-12: sends the axe action and shows the server’s broken-tool refusal', async () => {
  const pinia = createPinia();
  setActivePinia(pinia);
  const map = new HexMapBuilder(testGame()).name('tool-wear').width(3).height(3).build();
  const heroAt = { columnIndex: 1, rowIndex: 1 };
  const treeAt = { columnIndex: 1, rowIndex: 0 };
  const tree = map.tiles.find(
    (tile) =>
      tile.coordinates.columnIndex === treeAt.columnIndex && tile.coordinates.rowIndex === 0,
  )!;
  putTestToken(map, tree, HexObjectFactory.create(fixtureTokenId(K.TREE, treeAt), K.TREE));
  tree.isRevealed = true;
  useWorldMapStore().map = map;
  const hero = useHeroStore();
  showFakeHeroAt(heroAt);
  useHeroToolStore().useTool(K.AXE, heroAt, treeAt);
  const send = vi.spyOn(hero, 'startHexAction').mockResolvedValue([
    {
      type: 'HEX_ACTION_START_REJECTED',
      payload: { coordinates: treeAt, actionType: EHexActionType.CUT, message: 'Tool is broken!' },
    },
  ]);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = createApp({
    render: () => [h(ToolHexTile, { tileWidth: 60, tileHeight: 52 }), h(ActionAlertBanner)],
  })
    .use(pinia)
    .use(i18n);
  app.mount(host);
  try {
    host.querySelector<HTMLElement>('[data-testid="tool-action-button"]')!.click();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0].payload).toMatchObject({
      actionType: EHexActionType.CUT,
      toolKey: K.AXE,
    });
    await vi.waitFor(() =>
      expect(host.querySelector('[data-testid="action-alert-banner"]')?.textContent).toContain(
        'Tool is broken!',
      ),
    );
  } finally {
    app.unmount();
    host.remove();
    send.mockRestore();
  }
});
