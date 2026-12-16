import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, nextTick } from 'vue';
import type { QuestProjection } from '@hexoflat/engine/quests/projection';
import { appRouter } from '@/router/app-router';
import { ROUTES } from '@/router/routes';
import { applyQuestRun, questRun, resetQuestRun } from '@/services/quests/quest-run-projection';
import { closeKnowledgePanel } from './use-knowledge-panel';
import { useQuestMapRoute } from './use-quest-map-route';

const { replace } = vi.hoisted(() => ({ replace: vi.fn().mockResolvedValue(undefined) }));

vi.mock('@/router/app-router', async () => {
  const { shallowRef } = await import('vue');
  const router = { currentRoute: shallowRef({ name: 'world' }), replace };
  return { appRouter: () => router };
});
vi.mock('./use-knowledge-panel', () => ({ closeKnowledgePanel: vi.fn() }));

describe('quest map route synchronization', () => {
  let scope: ReturnType<typeof effectScope>;

  beforeEach(() => {
    vi.clearAllMocks();
    resetQuestRun();
    appRouter().currentRoute.value = { name: ROUTES.WORLD } as ReturnType<
      typeof appRouter
    >['currentRoute']['value'];
    scope = effectScope();
  });

  afterEach(() => scope.stop());

  function start() {
    scope.run(() => useQuestMapRoute(() => 'silesia'));
  }

  it('moves an active run to its quest URL and closes the quest board', async () => {
    start();
    questRun.value = { phase: 'walking' } as QuestProjection;
    await nextTick();
    expect(closeKnowledgePanel).toHaveBeenCalledWith(false);
    expect(replace).toHaveBeenCalledExactlyOnceWith({ name: ROUTES.QUEST_MAP });
  });

  it('restores an active run at the quest URL without replacing that route', () => {
    appRouter().currentRoute.value = { name: ROUTES.QUEST_MAP } as ReturnType<
      typeof appRouter
    >['currentRoute']['value'];
    questRun.value = { phase: 'walking' } as QuestProjection;
    start();
    expect(closeKnowledgePanel).toHaveBeenCalledWith(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it('waits on the quest URL until the server has said whether a run exists', async () => {
    appRouter().currentRoute.value = { name: ROUTES.QUEST_MAP } as ReturnType<
      typeof appRouter
    >['currentRoute']['value'];
    start();
    expect(replace).not.toHaveBeenCalled();
    applyQuestRun({ phase: 'walking' } as QuestProjection);
    await nextTick();
    expect(replace).not.toHaveBeenCalled();
  });

  it('falls back to the origin map when a quest URL has no active run', () => {
    appRouter().currentRoute.value = { name: ROUTES.QUEST_MAP } as ReturnType<
      typeof appRouter
    >['currentRoute']['value'];
    applyQuestRun(null);
    start();
    expect(replace).toHaveBeenCalledExactlyOnceWith({
      name: ROUTES.WORLD,
      params: { locationKey: 'silesia' },
    });
  });

  it('leaves the quest URL when the run is suspended or ended', async () => {
    appRouter().currentRoute.value = { name: ROUTES.QUEST_MAP } as ReturnType<
      typeof appRouter
    >['currentRoute']['value'];
    applyQuestRun({ phase: 'walking' } as QuestProjection);
    start();
    applyQuestRun(null);
    await nextTick();
    expect(replace).toHaveBeenCalledWith({
      name: ROUTES.WORLD,
      params: { locationKey: 'silesia' },
    });
  });
});
