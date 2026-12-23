import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, type App } from 'vue';
import { createPinia, getActivePinia, setActivePinia } from 'pinia';
import { BANNER_MESSAGE_LIFETIME_MS, useBannerMessageStore } from '@/stores/banner-message-store';
import ActionAlertBanner from './action-alert-banner.vue';

let app: App;
let host: HTMLElement;

const banner = () => host.querySelector<HTMLElement>('[data-testid="action-alert-banner"]');

function mountBanner() {
  app = createApp(ActionAlertBanner).use(getActivePinia()!);
  app.mount(host);
}

async function passTime(ms: number) {
  vi.advanceTimersByTime(ms);
  await nextTick();
}

describe('action alert banner', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setActivePinia(createPinia());
    host = document.createElement('div');
    document.body.appendChild(host);
    mountBanner();
  });
  afterEach(() => {
    app.unmount();
    host.remove();
    vi.useRealTimers();
  });

  it('keeps showing a warning with the red mark and the Will icon as before', async () => {
    useBannerMessageStore().showMessage('Not enough Will', 'will', 3);
    await nextTick();
    expect(banner()?.dataset.tone).toBe('warn');
    expect(banner()?.querySelector('.action-alert-mark')).not.toBeNull();
    expect(banner()?.querySelector('[data-testid="action-alert-will-icon"]')).not.toBeNull();
    expect(banner()?.querySelector('[data-testid="action-alert-will-cost"]')?.textContent).toBe(
      '3',
    );
  });

  it('shows the price with the coin sprite for a coin warning', async () => {
    useBannerMessageStore().showMessage('Not enough coins to pay', 'coins', 100);
    await nextTick();
    const icon = banner()?.querySelector('[data-testid="action-alert-coins-icon"]');
    expect(icon?.getAttribute('src')).toContain('coin');
    expect(banner()?.querySelector('[data-testid="action-alert-will-icon"]')).toBeNull();
    expect(banner()?.textContent).toContain('(100)');
  });

  it('drops the red mark for a hint or a success', async () => {
    const bannerMessage = useBannerMessageStore();
    bannerMessage.showMessage('Put coins in your hand', null, null, 'info');
    await nextTick();
    expect(banner()?.querySelector('.action-alert-mark')).toBeNull();
    expect(banner()?.classList.contains('is-info')).toBe(true);

    bannerMessage.showMessage('You unlock the stash chest', null, null, 'success');
    await nextTick();
    expect(banner()?.querySelector('.action-alert-mark')).toBeNull();
    expect(banner()?.classList.contains('is-success')).toBe(true);
  });

  it('goes back to a warning for the next plain message', async () => {
    const bannerMessage = useBannerMessageStore();
    bannerMessage.showMessage('Done', null, null, 'success');
    bannerMessage.showMessage('Too far');
    await nextTick();
    expect(banner()?.dataset.tone).toBe('warn');
    bannerMessage.clearMessage();
    expect(bannerMessage.tone).toBe('warn');
  });

  it('REQ-BANNER-01 shows a set message and replaces it with the second one', async () => {
    const bannerMessage = useBannerMessageStore();
    bannerMessage.showMessage('Not enough Will', 'will', 3);
    await nextTick();
    expect(banner()?.textContent).toContain('Not enough Will');

    bannerMessage.showMessage('Too far');
    await nextTick();
    expect(banner()?.textContent).toContain('Too far');
    expect(banner()?.textContent).not.toContain('Not enough Will');
    expect(banner()?.querySelector('[data-testid="action-alert-will-icon"]')).toBeNull();
    expect(banner()?.querySelector('[data-testid="action-alert-will-cost"]')).toBeNull();
  });

  it('REQ-BANNER-02 clears the message when its lifetime ends', async () => {
    useBannerMessageStore().showMessage('Too far');
    await passTime(BANNER_MESSAGE_LIFETIME_MS - 1);
    expect(useBannerMessageStore().text).toBe('Too far');
    await passTime(1);
    expect(useBannerMessageStore().text).toBeNull();
  });

  it('REQ-BANNER-02 starts with no message after a reload', async () => {
    useBannerMessageStore().showMessage('Too far');
    app.unmount();
    setActivePinia(createPinia());
    mountBanner();
    await nextTick();
    expect(banner()).toBeNull();
  });

  it('REQ-BANNER-02 cancels the timer when the message is cleared', () => {
    const bannerMessage = useBannerMessageStore();
    bannerMessage.showMessage('Too far');
    bannerMessage.clearMessage();
    expect(bannerMessage.text).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('REQ-BANNER-04 shows no old message when the banner mounts again', async () => {
    useBannerMessageStore().showMessage('Too far');
    await nextTick();
    expect(banner()).not.toBeNull();
    app.unmount();
    await passTime(BANNER_MESSAGE_LIFETIME_MS);
    mountBanner();
    await nextTick();
    expect(banner()).toBeNull();
  });

  it.each(['Too far', 'Not enough Will'])(
    'REQ-BANNER-04 gives a second message its own lifetime: %s',
    async (second) => {
      const bannerMessage = useBannerMessageStore();
      bannerMessage.showMessage('Too far');
      await passTime(2000);
      bannerMessage.showMessage(second);
      await passTime(BANNER_MESSAGE_LIFETIME_MS - 1);
      expect(banner()?.textContent).toContain(second);
      expect(bannerMessage.text).toBe(second);
      await passTime(1);
      expect(bannerMessage.text).toBeNull();
    },
  );
});
