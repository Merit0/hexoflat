import { afterEach, expect, it, vi } from 'vitest';
import { nextTick, watch } from 'vue';
import type { ServerWorld } from '@hexoflat/engine/world/server-world';
import { flipToken } from '@hexoflat/engine/world/token-flip';
import { seedShowing } from '@hexoflat/engine/token-interaction/production-harvest-test-setup';
import { trackTokenFlip } from '@/services/world/token-flips';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { useHeroStore } from '@/stores/hero-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { fakeProgressRow, sentCommands } from '@/test-support/fake-player-server';
import { toolRingOverPile } from '@/test-support/tool-ring-over-pile';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/render/use-hex-board', () => ({ useHexBoard: vi.fn() }));

const { toolOver } = toolRingOverPile();
const ROCKS = { kind: 'rock', tool: 'pickaxe', count: 2 } as const;
const TOP = 'play:t2';
const shown = (host: ParentNode, id: string) => host.querySelector(`[data-testid="${id}"]`);

let land: () => void = () => {};
afterEach(() => land());

function flipOfTop(): void {
  trackTokenFlip(TOP, new Promise<void>((resolve) => (land = resolve)));
}

async function pickaxeOverRocks() {
  const { button, laid, toolId } = await toolOver(ROCKS, 'silesia');
  return { button: button!, laid, toolId, host: button!.closest('.hex-map')! };
}

it('REQ-RT-075 the click hides the tool before the server answers', async () => {
  const { button, laid, host } = await pickaxeOverRocks();

  button.click();
  await nextTick();

  expect(shown(host, 'tool-hex-tile')).toBeNull();
  await vi.waitFor(() => expect(laid().at(-1)?.face).toBe('BACK'));
  await vi.waitFor(() => expect(useHeroStore().isHeroMoving).toBe(false));
  expect(shown(host, 'tool-hex-tile')).toBeNull();
});

it('REQ-RT-076 rapid clicks send one command', async () => {
  const { button, laid } = await pickaxeOverRocks();

  for (let click = 0; click < 5; click += 1) button.click();
  await vi.waitFor(() => expect(laid().at(-1)?.face).toBe('BACK'));
  button.click();
  await vi.waitFor(() => expect(useHeroStore().isHeroMoving).toBe(false));

  expect(sentCommands.filter(({ command }) => command.type === 'WORLD_INTERACT')).toHaveLength(1);
  expect(laid().map(({ face }) => face)).toEqual(['FRONT', 'BACK']);
});

it('REQ-RT-077 the hero is busy until the token lands', async () => {
  const { button, laid } = await pickaxeOverRocks();
  const world = useWorldMapStore();
  const stop = watch(
    () => world.snapshot,
    () => flipOfTop(),
  );

  button.click();
  await vi.waitFor(() => expect(laid().at(-1)?.face).toBe('BACK'));
  await new Promise((resolve) => setTimeout(resolve, 20));
  stop();
  expect(useHeroStore().isHeroMoving).toBe(true);

  land();
  await vi.waitFor(() => expect(useHeroStore().isHeroMoving).toBe(false));
});

it('REQ-RT-078 a refused harvest shows the tool and its action again and turns nothing', async () => {
  const { button, laid, host } = await pickaxeOverRocks();
  fakeProgressRow().state.knowledge.current = 0;

  button.click();
  await nextTick();
  expect(shown(host, 'tool-hex-tile')).toBeNull();
  await vi.waitFor(() => expect(useBannerMessageStore().text).toBeTruthy());
  await nextTick();

  expect(shown(host, 'tool-hex-tile')).not.toBeNull();
  expect(shown(host, 'tool-action-button')).toHaveProperty('dataset.action', 'MINE');
  expect(laid().map(({ face }) => face)).toEqual(['FRONT', 'FRONT']);
  expect(useHeroStore().isHeroMoving).toBe(false);
});

it('REQ-RT-077 a turned token offers its own action only after it lands', async () => {
  const prepare = (board: ServerWorld) => {
    flipToken(board.map, TOP, seedShowing(board, TOP, 'stone'));
  };
  const { button } = await toolOver({ ...ROCKS, tool: 'hand', prepare }, 'silesia');
  const host = button!.closest('.hex-map')!;

  flipOfTop();
  await nextTick();
  expect(shown(host, 'tool-action-button')).toBeNull();

  land();
  await vi.waitFor(() =>
    expect(shown(host, 'tool-action-button')).toHaveProperty('dataset.action', 'TAKE'),
  );
});
