import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { i18n } from '@/i18n';
import en from '@/locales/en/ui.json';
import uk from '@/locales/uk/ui.json';
import { buildHexInfo } from '@/services/hex-info/build-hex-info';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import {
  announceDelveBossDefeated,
  announceDelveClosed,
  delveClosedOf,
  delveRefusalText,
  withDelveEntrance,
} from './delve-messages';

const t = (key: string, params?: Record<string, unknown>) => i18n.global.t(key, params ?? {});
const rejected = (reason: string, closedUntilDay?: number) => [
  { type: 'DELVE_REJECTED', payload: { heroId: 'hero', reason, closedUntilDay } },
];
const closed = (reason: string) => [
  { type: 'WORLD_TRAVELLED', payload: {} },
  { type: 'DELVE_CLOSED', payload: { heroId: 'hero', reason, closedUntilDay: 4, mapIds: ['m'] } },
];

describe('the messages of a delve', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    i18n.global.locale.value = 'en';
  });

  it('prints the decided refusal and question in both languages', () => {
    expect(en.delve.reject.DELVE_CLOSED).toBe('Closed until day {n}');
    expect(uk.delve.reject.DELVE_CLOSED).toBe('Закрито до дня {n}');
    expect(en.delve.confirm.question).toBe('You have {will} Will. Recommended {n}. Enter?');
    expect(uk.delve.confirm.question).toBe('У тебе {will} Волі. Рекомендовано {n}. Увійти?');
    expect(uk.delve.recommended).toBe('Рекомендовано: {n} Волі');
  });

  it('names the day of a closed entrance and keeps quiet about other refusals', () => {
    expect(delveRefusalText(rejected('DELVE_CLOSED', 7), t)).toBe('Closed until day 7');
    expect(delveRefusalText(rejected('DELVE_DISABLED'), t)).toBe(en.delve.reject.DELVE_DISABLED);
    expect(delveRefusalText(rejected('SOMETHING_ELSE'), t)).toBeNull();
    expect(delveRefusalText([], t)).toBeNull();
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

  it.each([
    ['FREE', undefined, 'Free to enter', 'good'],
    ['OPEN', undefined, 'Delve in progress', 'good'],
    ['CLOSED', 3, 'Closed until day 3', 'warn'],
  ] as const)(
    'the hover card of a %s entrance says the Will and the state',
    (status, day, label, tone) => {
      const object = HexObjectFactory.create(HEXOBJECT_KEYS.CAVE_ENTRANCE, {
        columnIndex: 10,
        rowIndex: 3,
      });
      const info = buildHexInfo(object, '', t, (key) => i18n.global.te(key));
      const view = withDelveEntrance(
        info,
        { status, closedUntilDay: day, recommendedCapacity: 150 },
        t,
      );
      expect(view.note).toBe('Recommended: 150 Will');
      expect(view.tags).toEqual([...info.tags, { id: `delve-${status}`, label, tone }]);
    },
  );
});
