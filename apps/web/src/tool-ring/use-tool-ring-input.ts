import { onBeforeUnmount, onMounted, type Ref } from 'vue';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { ToolRing } from './tool-ring';

export const WHEEL_TICK_MS = 180;

interface ToolRingInput {
  ring: Pick<ToolRing, 'places' | 'takeNext'>;
  surface: Readonly<Ref<HTMLElement | null>>;
  centreOf: (cell: Readonly<IHexCoordinates>) => { x: number; y: number };
}

export function useToolRingInput({ ring, surface, centreOf }: ToolRingInput): void {
  let lastTickAt = -Infinity;
  let listeningOn: HTMLElement | null = null;

  function nearestPlace(board: HTMLElement, { clientX, clientY }: WheelEvent) {
    const { left, top } = board.getBoundingClientRect();
    const distanceTo = (cell: Readonly<IHexCoordinates>) => {
      const { x, y } = centreOf(cell);
      return Math.hypot(left + x - clientX, top + y - clientY);
    };
    return [...ring.places.value].sort((a, b) => distanceTo(a) - distanceTo(b)).at(0);
  }

  function onWheel(event: WheelEvent): void {
    event.preventDefault();
    const now = Date.now();
    if (!listeningOn || event.deltaY === 0 || now - lastTickAt < WHEEL_TICK_MS) return;
    lastTickAt = now;
    const near = nearestPlace(listeningOn, event);
    if (near) ring.takeNext(near);
  }

  onMounted(() => {
    listeningOn = surface.value;
    listeningOn?.addEventListener('wheel', onWheel, { passive: false });
  });
  onBeforeUnmount(() => {
    listeningOn?.removeEventListener('wheel', onWheel);
    listeningOn = null;
  });
}
