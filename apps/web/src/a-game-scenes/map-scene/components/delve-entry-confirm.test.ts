import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HexMapBuilder } from '@hexoflat/engine/map/builders/hex-map-builder';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import type { HexTileModel } from '@hexoflat/engine/map/models/hex-tile-model';
import { createKnowledgeState } from '@hexoflat/engine/knowledge/state';
import { i18n } from '@/i18n';
import { confirmDelveEntry, delveEntryQuestion } from '@/composables/use-delve-entry';
import { applyDelveProjection } from '@/services/delves/delve-projection';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import DelveEntryConfirm from './delve-entry-confirm.vue';

const GATE = { columnIndex: 1, rowIndex: 0 };
const ENTRANCE_ID = 'silesia.1-0';

let app: App;
let host: HTMLElement;
let tile: HexTileModel;

const element = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const enter = () => confirmDelveEntry(tile, EHexActionType.ENTER);

function withWill(current: number) {
  useHeroStore().knowledge = { ...createKnowledgeState('hero'), current };
}

function entrance(status: 'FREE' | 'OPEN' | 'CLOSED') {
  applyDelveProjection({
    delveEntrances: { [ENTRANCE_ID]: { status, recommendedCapacity: 80 } },
  });
}

async function asked(): Promise<{ entered: Promise<boolean>; settled: () => boolean }> {
  const done = vi.fn();
  const entered = enter();
  void entered.then(done);
  await nextTick();
  return { entered, settled: () => done.mock.calls.length > 0 };
}

describe('entering a delve with less Will than recommended', () => {
  beforeEach(() => {
    const pinia = createPinia();
    setActivePinia(pinia);
    i18n.global.locale.value = 'en';
    const map = new HexMapBuilder().name('gate').width(3).height(3).build();
    tile = map.tiles.find(
      ({ coordinates }) => coordinates.columnIndex === 1 && coordinates.rowIndex === 0,
    )!;
    tile.hexobject = HexObjectFactory.create(HEXOBJECT_KEYS.CAVE_ENTRANCE, GATE);
    const world = useWorldMapStore();
    world.map = map;
    world.currentLocationKey = 'silesia';
    withWill(79);
    entrance('FREE');
    host = document.createElement('div');
    document.body.appendChild(host);
    app = createApp(DelveEntryConfirm).use(pinia).use(i18n);
    app.mount(host);
  });
  afterEach(() => {
    app.unmount();
    host.remove();
    applyDelveProjection({});
  });

  it('asks with both numbers and enters only after the confirm', async () => {
    const { entered, settled } = await asked();
    expect(element('delve-entry-question')?.textContent?.trim()).toBe(
      'You have 79 Will. Recommended 80. Enter?',
    );
    expect(settled()).toBe(false);
    element('delve-entry-confirm')!.click();
    expect(await entered).toBe(true);
    await nextTick();
    expect(element('delve-entry')).toBeNull();
  });

  it('asks for a delve in progress too', async () => {
    entrance('OPEN');
    await asked();
    expect(element('delve-entry')).not.toBeNull();
  });

  it('cancel and Escape refuse the entry', async () => {
    const first = await asked();
    element('delve-entry-cancel')!.click();
    expect(await first.entered).toBe(false);
    const second = await asked();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(await second.entered).toBe(false);
  });

  it('a step or another map takes the question back', async () => {
    const first = await asked();
    useHeroStore().heroCoordinates = { columnIndex: 2, rowIndex: 2 };
    expect(await first.entered).toBe(false);
    const second = await asked();
    useWorldMapStore().currentMapId = 'elsewhere';
    expect(await second.entered).toBe(false);
  });

  it('a second question answers the first one with no', async () => {
    const first = await asked();
    const second = await asked();
    expect(await first.entered).toBe(false);
    expect(second.settled()).toBe(false);
  });

  it.each([
    ['exactly the recommended Will', () => withWill(80)],
    ['a closed entrance, which the server refuses', () => entrance('CLOSED')],
    ['an entrance the server does not list', () => applyDelveProjection({})],
    [
      'an object that is no delve',
      () => {
        tile.hexobject = HexObjectFactory.create(HEXOBJECT_KEYS.CAVE_EXIT, GATE);
      },
    ],
  ])('never asks for %s', async (_name, arrange) => {
    arrange();
    expect(await enter()).toBe(true);
    expect(delveEntryQuestion.value).toBeNull();
  });
});
