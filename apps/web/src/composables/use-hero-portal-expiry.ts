import { watch } from 'vue';
import { sendWorldCommand } from '@/services/inventory/inventory-sync';
import { useWorldMapStore } from '@/stores/world-map-store';

const RETRY_MS = 5000;

export function useHeroPortalExpiry(): void {
  const world = useWorldMapStore();

  watch(
    () => world.snapshot?.portalExpiry?.originId,
    (originId, _, onCleanup) => {
      const expiry = world.snapshot?.portalExpiry;
      if (!originId || !expiry) return;
      let timer: ReturnType<typeof setTimeout>;
      const isOpen = () => world.snapshot?.portalExpiry?.originId === originId;
      const schedule = (delayMs: number) => {
        timer = setTimeout(() => void expire(originId), delayMs);
      };
      async function expire(id: string): Promise<void> {
        const expectedMapId = world.snapshot?.boardId;
        if (!expectedMapId || !isOpen()) return;
        const result = await sendWorldCommand('WORLD_EXPIRE_PORTAL', {
          originId: id,
          expectedMapId,
        });
        if (result.ok) {
          world.applyWorldResult(result);
          return;
        }
        if (world.currentMapId === expectedMapId) await world.refetchWorld();
        if (isActive && isOpen()) schedule(RETRY_MS);
      }
      let isActive = true;
      schedule(expiry.remainingMs);
      onCleanup(() => {
        isActive = false;
        clearTimeout(timer);
      });
    },
    { immediate: true },
  );
}
