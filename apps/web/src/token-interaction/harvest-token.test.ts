import { expect, it, vi } from 'vitest';
import type * as BackPools from '@hexoflat/engine/content/back-pools.content';
import type * as ContentMap from '@hexoflat/engine/content/content-map';
import { HOLLOW_TREE } from '@hexoflat/engine/token-interaction/harvest-content-test-setup';
import { HOLLOW_BOULDER } from '@hexoflat/engine/world/back-pool-test-setup';
import type * as EnabledTokenKinds from '@hexoflat/engine/world/enabled-token-kinds';
import { i18n } from '@/i18n';
import { sentCommands } from '@/test-support/fake-player-server';
import { toolRingOverPile } from '@/test-support/tool-ring-over-pile';

vi.mock('@hexoflat/engine/content/content-map', async (importOriginal) => {
  const original = await importOriginal<typeof ContentMap>();
  const { contentWithHarvest } =
    await import('@hexoflat/engine/token-interaction/harvest-content-test-setup');
  return { ...original, CONTENT: contentWithHarvest(original.CONTENT) };
});
vi.mock('@hexoflat/engine/content/back-pools.content', async (importOriginal) => {
  const { TEST_POOLS } = await import('@hexoflat/engine/world/back-pool-test-setup');
  return { ...(await importOriginal<typeof BackPools>()), BACK_POOLS: TEST_POOLS };
});
vi.mock('@hexoflat/engine/world/enabled-token-kinds', async (importOriginal) => {
  const { kindsWithHarvest } =
    await import('@hexoflat/engine/token-interaction/harvest-content-test-setup');
  return kindsWithHarvest(await importOriginal<typeof EnabledTokenKinds>());
});
vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/render/use-hex-board', () => ({ useHexBoard: vi.fn() }));

const { toolOver } = toolRingOverPile();

const ROWS = [
  { kind: HOLLOW_TREE, tool: 'axe', action: 'CUT', text: 'cut', count: 1 },
  { kind: HOLLOW_BOULDER, tool: 'pickaxe', action: 'MINE', text: 'mine', count: 2 },
] as const;
it.each(ROWS)('REQ-RT-018 the $tool shows $action and turns one token over', async (row) => {
  const { action, text, count } = row;
  const { button, laid, toolId } = await toolOver(row, 'silesia');
  expect(button!.dataset.action).toBe(action);
  expect(button!.textContent?.trim()).toBe(i18n.global.t(`itemTooltip.capability.${text}`));

  button!.click();
  await vi.waitFor(() => expect(laid()).toHaveLength(count - 1));

  expect(sentCommands.map(({ command }) => command)).toMatchObject([
    { type: 'WORLD_INTERACT', payload: { toolId, targetId: `play:t${count}`, action } },
  ]);
  for (const { options } of laid()) expect(options).toEqual([{ toolId, action }]);
});

it.each(ROWS)('REQ-RT-042 the $tool shows no $action in the camp', async (row) => {
  const { button, laid } = await toolOver(row, 'camping');

  expect(laid()).toHaveLength(row.count);
  expect(button).toBeNull();
});
