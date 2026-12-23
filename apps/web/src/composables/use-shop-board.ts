import { useTraderStore } from '@/stores/trader-store';
import { shopDragCancel } from '@/composables/use-shop-drag';
import { clearShopSelection } from '@/composables/shop-selection';

export function closeShopBoard(): void {
  clearShopSelection();
  shopDragCancel();
  useTraderStore().close();
}
