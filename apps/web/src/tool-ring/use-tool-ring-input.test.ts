import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { computed, createApp, h, ref, type App } from 'vue';
import { useToolRingInput, WHEEL_TICK_MS } from './use-tool-ring-input';

const LEFT = { columnIndex: 0, rowIndex: 0 };
const RIGHT = { columnIndex: 2, rowIndex: 0 };
const takeNext = vi.fn();
let app: App;
let board: HTMLElement;
let host: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  takeNext.mockClear();
  host = document.createElement('div');
  app = createApp({
    setup() {
      const surface = ref<HTMLElement | null>(null);
      useToolRingInput({
        ring: { places: computed(() => [LEFT, RIGHT]), takeNext },
        surface,
        centreOf: ({ columnIndex }) => ({ x: columnIndex * 100, y: 0 }),
      });
      return () => h('div', { ref: surface });
    },
  });
  app.mount(host);
  board = host.firstElementChild as HTMLElement;
});
afterEach(() => {
  app.unmount();
  vi.useRealTimers();
});

function wheel(target: EventTarget, init: WheelEventInit = {}) {
  const event = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, 'clientX', { value: init.clientX ?? 0 });
  Object.defineProperty(event, 'clientY', { value: 0 });
  target.dispatchEvent(event);
  return event;
}

it('REQ-TOOL-31 a tick takes the cell nearest to the pointer and does not scroll the page', () => {
  expect(wheel(board, { clientX: 170 }).defaultPrevented).toBe(true);
  expect(takeNext).toHaveBeenCalledWith(RIGHT);

  vi.advanceTimersByTime(WHEEL_TICK_MS);
  wheel(board, { clientX: 20 });
  expect(takeNext).toHaveBeenLastCalledWith(LEFT);
});

it('REQ-TOOL-31 allows one tick per 180 ms', () => {
  wheel(board);
  vi.advanceTimersByTime(WHEEL_TICK_MS - 1);
  expect(wheel(board).defaultPrevented).toBe(true);
  expect(takeNext).toHaveBeenCalledTimes(1);

  vi.advanceTimersByTime(1);
  wheel(board);
  expect(takeNext).toHaveBeenCalledTimes(2);
});

it('REQ-TOOL-31 ignores the wheel outside the board and after unmount', () => {
  expect(wheel(host).defaultPrevented).toBe(false);
  wheel(board, { deltaY: 0 });
  app.unmount();
  wheel(board);

  expect(takeNext).not.toHaveBeenCalled();
});
