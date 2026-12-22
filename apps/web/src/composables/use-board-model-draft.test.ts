import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { seedFakeSession } from '@/test-support/fake-session';
import { useWorldMapStore } from '@/stores/world-map-store';
import { BOARD_MODELS } from '@hexoflat/engine/content/boards/models/index';
import { useBoardModelDraft } from './use-board-model-draft';

describe('useBoardModelDraft', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    seedFakeSession('hero-draft');
    useWorldMapStore().loadLocationMap('cave');
  });

  it('a different tier is passed to the preview params', () => {
    const model = useBoardModelDraft('cave');
    model.params.value.tier = 3;

    expect(model.previewError.value).toBeNull();
    expect(model.board.value?.descriptor).toMatchObject({ params: { tier: 3 } });
  });

  it('previews every board model of the catalogue without an error', () => {
    for (const id of Object.keys(BOARD_MODELS))
      expect(useBoardModelDraft(id).previewError.value, id).toBeNull();
  });

  it('REQ-DEV-BOARD-05 inspecting a cell returns the trace entries that created it', () => {
    const model = useBoardModelDraft('cave');
    const [{ coordinates }] = model.board.value!.map.cells;

    model.inspectedCoordinates.value = coordinates;

    expect(model.inspectedEntries.value.length).toBeGreaterThan(0);
    expect(model.inspectedEntries.value).toEqual(model.board.value!.trace.entriesAt(coordinates));
  });

  it('REQ-DEV-BOARD-06 keeps the active board and its descriptor while regenerating the preview', () => {
    const model = useBoardModelDraft('cave');
    const world = useWorldMapStore();
    const { snapshot, descriptor, currentMapId } = world;
    const first = model.board.value;
    const seed = model.seed.value;

    model.inspectedCoordinates.value = { columnIndex: 3, rowIndex: 3 };
    model.nextSeed();

    expect(model.seed.value).not.toBe(seed);
    expect(model.board.value).not.toBe(first);
    expect(model.inspectedCoordinates.value).toBeNull();
    expect(world.snapshot).toBe(snapshot);
    expect(world.descriptor).toBe(descriptor);
    expect(world.currentMapId).toBe(currentMapId);
  });
});
