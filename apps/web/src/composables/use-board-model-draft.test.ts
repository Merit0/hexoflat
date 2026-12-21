import { parseCoordinateKey } from '@hexoflat/engine/boards/board-cell-map';
import { EHexobjectGroup } from '@hexoflat/engine/abstraction/hexobject-abstraction';
import { getPrototype } from '@hexoflat/engine/content/content-accessors';
import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { seedFakeSession } from '@/test-support/fake-session';
import { useWorldMapStore } from '@/stores/world-map-store';
import { BOARD_MODELS } from '@hexoflat/engine/content/boards/models/index';
import { DELVE_PROFILES } from '@hexoflat/engine/content/delves/index';
import { useBoardModelDraft } from './use-board-model-draft';

describe('useBoardModelDraft', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    seedFakeSession('hero-draft');
    useWorldMapStore().loadLocationMap('cave');
  });

  it('lists every rule of the current cave with wanted and placed counts', () => {
    const model = useBoardModelDraft('cave');

    expect(model.rules.value.map((rule) => rule.ruleId)).toEqual(['rocks', 'treasure']);
    for (const rule of model.rules.value) expect(rule.wanted).toBeGreaterThanOrEqual(rule.placed);
  });

  it('adjust marks the draft dirty and changes the preview; reset brings the model back', () => {
    const model = useBoardModelDraft('cave');
    const before = model.rules.value.find((rule) => rule.ruleId === 'rocks')?.placed ?? 0;

    model.adjust('rocks', 3);
    const after = model.rules.value.find((rule) => rule.ruleId === 'rocks')?.placed ?? 0;

    expect(model.isDirty.value).toBe(true);
    expect(after).toBeGreaterThan(before);

    model.reset();
    expect(model.isDirty.value).toBe(false);
    expect(model.rules.value.find((rule) => rule.ruleId === 'rocks')?.placed).toBe(before);
  });

  it('hovering a rule highlights exactly the cells it placed in the preview', () => {
    const model = useBoardModelDraft('cave');
    const rocks = model.rules.value.find((rule) => rule.ruleId === 'rocks');

    model.hoveredRuleId.value = 'rocks';
    expect(model.highlightedCells.value.size).toBe(rocks?.placed);

    model.hoveredRuleId.value = null;
    expect(model.highlightedCells.value.size).toBe(0);
  });

  it('a different tier is passed to the preview params', () => {
    const model = useBoardModelDraft('cave');
    model.params.value.tier = 3;

    expect(model.previewError.value).toBeNull();
    expect(model.board.value?.descriptor).toMatchObject({ params: { tier: 3 } });
  });

  it('REQ-DEV-BOARD-04 previews a delve cave with the squads and chances of the first delve profile using it', () => {
    const model = useBoardModelDraft('delve-cave');
    model.seed.value = '00000000-0000-4000-8000-000000000001';
    model.params.value.tier = 3;
    const profile = DELVE_PROFILES.find(({ caveRecipe }) => caveRecipe === 'delve-cave')!;
    const rosterKeys = new Set(profile.squads.map(({ squad }) => squad));

    expect(model.previewError.value).toBeNull();
    const squads = Array.from(model.board.value!.cells.entries(), ([, cell]) => cell.hexobject)
      .filter(
        (object) =>
          object && getPrototype(object.hexobjectKey).groupType === EHexobjectGroup.CREATURE,
      )
      .map((object) => object!.hexobjectKey);
    expect(squads.length).toBeGreaterThan(0);
    for (const key of squads) expect(rosterKeys.has(key)).toBe(true);
    expect(model.board.value?.descriptor).toMatchObject({
      params: { tier: 3, guardedChestChance: profile.guardedChestChance },
    });
  });

  it('previews every board model of the catalogue without an error', () => {
    for (const id of Object.keys(BOARD_MODELS))
      expect(useBoardModelDraft(id).previewError.value, id).toBeNull();
  });

  it('REQ-DEV-BOARD-05 inspecting a cell returns the trace entries that created it', () => {
    const model = useBoardModelDraft('cave');
    const [rock] = Array.from(model.board.value!.cells.entries()).find(
      ([, cell]) => cell.hexobject?.hexobjectKey === 'rock',
    )!;

    model.inspectedCoordinates.value = parseCoordinateKey(rock);

    const stages = model.inspectedEntries.value.map((entry) => entry.stage);
    expect(stages).toContain('objects');
    expect(model.inspectedEntries.value.some((entry) => entry.ruleId === 'rocks')).toBe(true);
  });

  it('REQ-DEV-BOARD-06 keeps the active board and its descriptor while editing and regenerating the preview', () => {
    const model = useBoardModelDraft('cave');
    const world = useWorldMapStore();
    const { snapshot, descriptor, currentMapId, dirtyTick } = world;
    const first = model.board.value;
    const seed = model.seed.value;

    model.adjust('rocks', 3);
    expect(model.board.value).not.toBe(first);
    expect(model.seed.value).toBe(seed);
    model.inspectedCoordinates.value = { columnIndex: 3, rowIndex: 3 };
    model.nextSeed();

    expect(model.seed.value).not.toBe(seed);
    expect(model.inspectedCoordinates.value).toBeNull();
    expect(world.snapshot).toBe(snapshot);
    expect(world.descriptor).toBe(descriptor);
    expect(world.currentMapId).toBe(currentMapId);
    expect(world.dirtyTick).toBe(dirtyTick);
  });
});
