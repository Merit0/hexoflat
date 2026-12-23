import { describe, expect, it, vi } from 'vitest';
import enContent from '@/locales/en/content.json';
import ukContent from '@/locales/uk/content.json';

const [firstGroup] = Object.keys(enContent.content) as (keyof typeof enContent.content)[];
const key = `content.${firstGroup}`;

describe('content texts', () => {
  it('are not in the startup messages and arrive in both locales when the game loads them', async () => {
    vi.resetModules();
    const { i18n } = await import('./index');
    const { loadContentMessages } = await import('./content-messages');
    expect(i18n.global.te(key, 'en')).toBe(false);
    expect(i18n.global.te(key, 'uk')).toBe(false);

    await loadContentMessages();

    expect(i18n.global.getLocaleMessage('en')).toMatchObject(enContent);
    expect(i18n.global.getLocaleMessage('uk')).toMatchObject(ukContent);
  });
});
