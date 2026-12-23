import { ref } from 'vue';
import { defineStore } from 'pinia';

export type BannerMessageIcon = 'will' | 'coins';
export type BannerMessageTone = 'warn' | 'info' | 'success';

export const BANNER_MESSAGE_LIFETIME_MS = 3000;

export const useBannerMessageStore = defineStore('bannerMessage', () => {
  const text = ref<string | null>(null);
  const icon = ref<BannerMessageIcon | null>(null);
  const willCost = ref<number | null>(null);
  const tone = ref<BannerMessageTone>('warn');
  let lifetimeTimer: ReturnType<typeof setTimeout> | undefined;

  function clearMessage() {
    clearTimeout(lifetimeTimer);
    text.value = null;
    icon.value = null;
    willCost.value = null;
    tone.value = 'warn';
  }

  function showMessage(
    newText: string,
    newIcon: BannerMessageIcon | null = null,
    newWillCost: number | null = null,
    newTone: BannerMessageTone = 'warn',
  ) {
    clearTimeout(lifetimeTimer);
    text.value = newText;
    icon.value = newIcon;
    willCost.value = newWillCost;
    tone.value = newTone;
    lifetimeTimer = setTimeout(clearMessage, BANNER_MESSAGE_LIFETIME_MS);
  }

  return { text, icon, willCost, tone, showMessage, clearMessage };
});
