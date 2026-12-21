import { dragCancel } from '@/composables/use-stash-drag';
import { useHeroStashStore } from '@/stores/hero-stash-store';

export function closeStashBoard() {
  dragCancel();
  useHeroStashStore().close();
}
