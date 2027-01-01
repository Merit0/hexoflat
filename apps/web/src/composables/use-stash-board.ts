import { isHeroBoardOpen } from '@/composables/use-hero-board-collapse';
import { dragCancel } from '@/composables/use-stash-drag';
import { i18n } from '@/i18n';
import { claimCampChest } from '@/services/inventory/inventory-sync';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { useHeroStashStore } from '@/stores/hero-stash-store';

export async function openStashBoard(): Promise<void> {
  if (!(await claimCampChest())) {
    useBannerMessageStore().showMessage(i18n.global.t('player.sync.claimFailed'));
    return;
  }
  useHeroStashStore().open();
  isHeroBoardOpen.value = true;
}

export function closeStashBoard() {
  dragCancel();
  useHeroStashStore().close();
}
