import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { i18n } from '@/i18n';
import en from '@/locales/en/ui.json';
import uk from '@/locales/uk/ui.json';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { announceDelveBossDefeated, announceDelveClosed, delveClosedOf } from './delve-messages';

const closed = (reason: string) => [
  { type: 'WORLD_TRAVELLED', payload: {} },
  { type: 'DELVE_CLOSED', payload: { heroId: 'hero', reason, closedUntilDay: 4, mapIds: ['m'] } },
];

describe('the messages of a delve', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    i18n.global.locale.value = 'en';
  });

  it.each([
    ['DEATH', 'warn', 'the hero fell'],
    ['FLEE', 'warn', 'the hero fled'],
    ['PUZZLE_LOST', 'warn', 'the secret path was lost'],
    ['BOSS', 'success', 'the boss is defeated'],
  ] as const)(
    'a delve closed by %s is announced once on the shared banner',
    (reason, tone, said) => {
      announceDelveClosed(closed(reason));
      const tool = useHeroToolStore();
      expect(tool.actionMessage).toContain(said);
      expect(tool.actionMessage).toContain('day 4');
      expect(tool.actionMessageTone).toBe(tone);
      expect(delveClosedOf([])).toBeNull();
    },
  );

  it('no closed delve leaves the banner alone', () => {
    useHeroToolStore().setActionMessage('kept');
    announceDelveClosed([{ type: 'WORLD_TRAVELLED', payload: {} }]);
    expect(useHeroToolStore().actionMessage).toBe('kept');
  });

  it.each(['en', 'uk'] as const)('announces the revealed portal in %s', (locale) => {
    i18n.global.locale.value = locale;
    announceDelveBossDefeated([{ type: 'DELVE_BOSS_DEFEATED', payload: {} }]);
    const tool = useHeroToolStore();
    expect(tool.actionMessage).toBe((locale === 'uk' ? uk : en).delve.bossPortalRevealed);
    expect(tool.actionMessageTone).toBe('success');
  });
});
