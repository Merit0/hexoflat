import { expect, it, vi } from 'vitest';
import { shownKindOf } from '@hexoflat/engine/world/server-world';
import type { ServerWorld } from '@hexoflat/engine/world/server-world';
import { flipToken } from '@hexoflat/engine/world/token-flip';
import { seedShowing } from '@hexoflat/engine/token-interaction/production-harvest-test-setup';
import { i18n } from '@/i18n';
import { sentCommands } from '@/test-support/fake-player-server';
import { toolRingOverPile } from '@/test-support/tool-ring-over-pile';
import { tokenCardOf, type TokenCardTexts } from '@/token-card/token-card';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/render/use-hex-board', () => ({ useHexBoard: vi.fn() }));

const { toolOver } = toolRingOverPile();
const cardTexts = (locale: 'en' | 'uk'): TokenCardTexts => ({
  t: (key, params) => i18n.global.t(key, params ?? {}, { locale }),
  te: (key) => i18n.global.te(key, locale),
});
const showing = (id: string, wanted: string) => (board: ServerWorld) => {
  flipToken(board.map, id, seedShowing(board, id, wanted));
};

it.each([
  { kind: 'tree', tool: 'axe', action: 'CUT', count: 1, shows: ['wooden-log'] },
  {
    kind: 'boulder',
    tool: 'pickaxe',
    action: 'MINE',
    count: 5,
    shows: ['stone', 'diamond', 'cave-entrance'],
  },
] as const)('REQ-RT-034 the $tool harvests the shipped $kind and its back shows', async (row) => {
  const { button, laid, toolId } = await toolOver(row, 'silesia');
  expect(button!.dataset.action).toBe(row.action);
  expect(laid().map(({ face }) => face)).toEqual(Array(row.count).fill('FRONT'));

  button!.click();
  await vi.waitFor(() => expect(laid().at(-1)?.face).toBe('BACK'));

  expect(sentCommands.at(-1)?.command).toMatchObject({
    payload: { toolId, targetId: `play:t${row.count}`, action: row.action },
  });
  expect(laid()).toHaveLength(row.count);
  expect(row.shows).toContain(laid().at(-1)!.activeKind);
});

it.each([
  { kind: 'tree', count: 1, item: 'wooden-log', action: 'TAKE' },
  { kind: 'boulder', count: 1, item: 'stone', action: 'TAKE' },
  { kind: 'boulder', count: 3, item: 'diamond', action: 'TAKE' },
  { kind: 'boulder', count: 3, item: 'cave-entrance', action: 'ENTER' },
] as const)('REQ-RT-034 the hand offers $action on a $kind that shows $item', async (row) => {
  const { kind, count, item, action } = row;
  const prepare = showing(`play:t${count}`, item);
  const { button, laid } = await toolOver({ kind, tool: 'hand', count, prepare }, 'silesia');

  expect(shownKindOf(laid().at(-1)!)).toBe(item);
  expect(button?.dataset.action).toBe(action);
});

it('REQ-RT-034 the hand offers nothing on a resource that shows its front', async () => {
  expect(
    (await toolOver({ kind: 'boulder', tool: 'hand', count: 2 }, 'silesia')).button,
  ).toBeNull();
});

it.each([
  ['wooden-log', 'Wooden Log', 'Колода'],
  ['stone', 'Stone', 'Камінь'],
  ['diamond', 'Diamond', 'Діамант'],
])('REQ-RT-030 the card of %s has its own texts and no amount', (kind, en, uk) => {
  const cards = (['en', 'uk'] as const).map((locale) => tokenCardOf(kind, cardTexts(locale)));

  expect(cards.map(({ title }) => title)).toEqual([en, uk]);
  for (const { description, stats, actions } of cards) {
    expect(description).toMatch(/\S/);
    expect(description).not.toMatch(/^content\./);
    expect(stats.map(({ id }) => id)).toEqual(['weight']);
    expect(actions).toMatchObject([{ id: 'TAKE', will: 0 }]);
  }
});

it('REQ-RT-030 the cards of the tree and the boulder show no amount', () => {
  for (const kind of ['tree', 'boulder'])
    expect(tokenCardOf(kind, cardTexts('en')).stats).toEqual([]);
});
