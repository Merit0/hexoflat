import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { i18n } from '@/i18n';
import { useQuestDetails } from '@/composables/use-quest-details';
import { applyQuestProjection } from '@/services/quests/quest-projection';
import { generatedQuestBoard } from '@/test-support/generated-quest-board';
import QuestBoard from './quest-board.vue';

let app: App | null = null;
let host: HTMLElement;

function mount() {
  const pinia = createPinia();
  setActivePinia(pinia);
  host = document.createElement('div');
  document.body.appendChild(host);
  app = createApp(QuestBoard).use(pinia).use(i18n);
  app.mount(host);
}

const byId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const board = generatedQuestBoard();
const seeker = board.offers.find(({ templateId }) => templateId === 'seeker-1')!;

describe('quest board: Treasure Seeker cards', () => {
  beforeEach(() => {
    applyQuestProjection({ questBoard: board });
  });
  afterEach(() => {
    useQuestDetails().close();
    app?.unmount();
    host.remove();
    app = null;
    vi.clearAllMocks();
  });

  it('shows the four prices of card I in its rule and never a total', async () => {
    mount();
    byId(`quest-row-${seeker.id}`)!.dispatchEvent(new MouseEvent('mouseenter'));
    await nextTick();
    const rule = document.querySelector(
      `[data-testid="quest-details-${seeker.id}-rule"]`,
    )!.textContent;
    expect(rule).toContain(String(seeker.accept.kind === 'will' && seeker.accept.amount));
    expect(rule).toContain(String(seeker.expedition!.steps));
    expect(rule).toContain(String(seeker.expedition!.stepCost * seeker.expedition!.backMultiplier));
    expect(document.querySelector(`[data-testid="quest-chips-${seeker.id}"]`)).toBeNull();
    expect(byId(`quest-card-${seeker.id}`)!.textContent).not.toMatch(/total|усього|разом/i);
  });

  it('only shows Seeker offers in the server list', () => {
    mount();
    expect(byId('quest-card-seeker-2')).toBeNull();
    expect(byId(`quest-card-${seeker.id}`)).not.toBeNull();
  });

  it('disables START and says why when the Will is below the entry', async () => {
    mount();
    expect((byId(`quest-start-${seeker.id}`) as HTMLButtonElement).disabled).toBe(true);
    byId(`quest-row-${seeker.id}`)!.dispatchEvent(new MouseEvent('mouseenter'));
    await nextTick();
    expect(document.querySelector(`[data-testid="quest-short-${seeker.id}"]`)).not.toBeNull();
  });
});
