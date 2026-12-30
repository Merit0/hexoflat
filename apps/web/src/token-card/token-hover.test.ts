import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, shallowRef, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import { projectWorldSnapshot } from '@hexoflat/engine/world/client-projection';
import { productionGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import { withTokensLaidOut } from '@hexoflat/engine/world/token-layout';
import WorldMapBoard from '@/a-game-scenes/map-scene/components/world-map-board.vue';
import { knowledgePanelMode } from '@/composables/use-knowledge-panel';
import { i18n } from '@/i18n';
import {
  heroCellOn,
  parseBoardSnapshot,
  type BoardSnapshot,
} from '@/services/world/board-snapshot';
import { useOverlayStore } from '@/stores/overlay-store';
import { heroTokenAt, tokenPileAt } from '@/test-support/board-fixtures';
import { createToolRing, TOOL_RING, type ToolRing } from '@/tool-ring/tool-ring';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
const renderer = vi.hoisted(
  () => ({}) as { onCellHover(cell: IHexCoordinates): void; onCellLeave(): void },
);
vi.mock('@/render/use-hex-board', () => ({
  useHexBoard: (options: typeof renderer) => Object.assign(renderer, options),
}));

const DOOR = { columnIndex: 7, rowIndex: 4 };
const BESIDE_DOOR = { columnIndex: 7, rowIndex: 5 };
const EMPTY_CELL = { columnIndex: 7, rowIndex: 6 };
const FAR_CELL = { columnIndex: 1, rowIndex: 1 };
const HAND = { id: 'hand', kind: 'hand', slot: 'weapon' } as const;

const snapshot = shallowRef<BoardSnapshot | null>(null);
const startLocale = i18n.global.locale.value;
let app: App;
let host: HTMLElement;
let ring: ToolRing;

const find = (testId: string) => document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
const card = () => find('hex-info-tooltip');
const title = () => find('hex-info-title')?.textContent;

function boardOf(location: LocationKey): BoardSnapshot {
  const game = productionGame();
  const world = createServerWorld(location, `${location}-1`, 'seed', 'hero-1', NO_GEAR, game);
  return parseBoardSnapshot(projectWorldSnapshot(withTokensLaidOut(world, 'DRAWN'), 'PLAYER', []));
}

async function hover(cell: IHexCoordinates): Promise<void> {
  renderer.onCellHover(cell);
  await nextTick();
}

beforeEach(async () => {
  i18n.global.locale.value = 'en';
  const pinia = createPinia();
  setActivePinia(pinia);
  snapshot.value = boardOf('camping');
  ring = createToolRing({
    board: shallowRef({ ...snapshot.value, hero: BESIDE_DOOR, tools: [HAND] }),
    inputAllowed: shallowRef(true),
  });
  host = document.body.appendChild(document.createElement('div'));
  app = createApp({
    render: () =>
      h(WorldMapBoard, { stageElement: null, snapshot: snapshot.value, referenceFrame: null }),
  });
  app.provide(TOOL_RING, ring).use(pinia).use(i18n).mount(host);
  await nextTick();
});

afterEach(() => {
  app.unmount();
  host.remove();
  i18n.global.locale.value = startLocale;
  knowledgePanelMode.value = null;
});

describe('the hover opens the card', () => {
  it('REQ-HOVER-001 the hero shows its translated name', async () => {
    await hover(heroCellOn(snapshot.value)!);

    expect(title()).toBe('Hero');
  });

  it('REQ-HOVER-001 the door shows its icon and the interactable seal', async () => {
    await hover(DOOR);

    expect(find('hex-info-icon')).not.toBeNull();
    expect(find('hex-info-seal')?.dataset.state).toBe('interactable');
  });

  it('REQ-HOVER-003 the door shows its price as free', async () => {
    await hover(DOOR);

    expect(find('hex-info-action-cost')?.textContent?.trim()).toBe('Free');
  });

  it('REQ-HOVER-003 the dungeon entrance shows 2 Will', async () => {
    const entrance = { ...heroTokenAt(EMPTY_CELL), id: 'entrance', kind: 'cave-entrance' };
    snapshot.value = { ...snapshot.value!, tokens: [entrance] };

    await hover(EMPTY_CELL);

    expect(find('hex-info-action-cost')?.textContent?.trim()).toBe('2 Will');
  });

  it('REQ-HOVER-001 the top token of a cell gives the card', async () => {
    const { tokens } = snapshot.value!;
    snapshot.value = { ...snapshot.value!, tokens: [...tokens, heroTokenAt(DOOR)] };

    await hover(DOOR);

    expect(title()).toBe('Hero');
  });

  it('REQ-HOVER-004 an empty cell shows no card', async () => {
    await hover(DOOR);

    await hover(EMPTY_CELL);

    await vi.waitFor(() => expect(card()).toBeNull());
  });
});

describe('the card of a stack', () => {
  const MOUNTAIN = { columnIndex: 7, rowIndex: 0 };
  const count = () => find('hex-info-count')?.textContent;
  const beneath = () => find('hex-info-beneath')?.textContent?.trim();
  const show = async (tokens: BoardSnapshot['tokens']) => {
    snapshot.value = { ...snapshot.value!, tokens };
    await nextTick();
  };
  const settled = (assert: () => void) => vi.waitFor(assert);

  it('REQ-RT-107 the count follows the boulders that TAKE leaves', async () => {
    const boulders = tokenPileAt('boulder', 5, EMPTY_CELL);
    await show(boulders);
    await hover(EMPTY_CELL);
    for (const left of [5, 4, 3, 2, 1]) {
      await show(boulders.slice(0, left));
      await settled(() =>
        expect(document.querySelectorAll('[data-testid="hex-info-count"]')).toHaveLength(1),
      );
      expect([title(), count(), beneath()]).toEqual(['Boulder', `×${left}`, undefined]);
    }
  });

  it.each([
    { activeKind: 'diamond', name: 'Diamond', action: 'Free' },
    { activeKind: 'cave-entrance', name: 'Cave Entrance', action: '2 Will' },
  ])('REQ-RT-108 the back $activeKind has its own title and no count', async (row) => {
    const boulders = tokenPileAt('boulder', 5, EMPTY_CELL);
    await show([...boulders.slice(0, 4), { ...boulders[4], face: 'BACK', ...row }]);
    await hover(EMPTY_CELL);

    expect([title(), count(), beneath()]).toEqual([row.name, undefined, 'Boulders beneath: 4']);
    expect(find('hex-info-action-cost')?.textContent?.trim()).toBe(row.action);

    i18n.global.locale.value = 'uk';
    await nextTick();
    expect(beneath()).toBe('Валунів під ним: 4');
  });

  it('REQ-RT-108 the last turned boulder has nothing beneath', async () => {
    const [boulder] = tokenPileAt('boulder', 1, EMPTY_CELL);
    await show([{ ...boulder, face: 'BACK', activeKind: 'diamond' }]);
    await hover(EMPTY_CELL);

    expect([title(), count(), beneath()]).toEqual(['Diamond', undefined, undefined]);
  });

  it('REQ-RT-109 a tree shows no count', async () => {
    await show(tokenPileAt('tree', 1, EMPTY_CELL));
    await hover(EMPTY_CELL);

    expect([title(), count()]).toEqual(['Tree', undefined]);
  });

  it('REQ-RT-114 a depleted mountain shows a muted zero and offers nothing', async () => {
    const silesia = boardOf('silesia');
    const cell = { coordinates: MOUNTAIN, cellType: 'mountain', mapConnector: null } as const;
    snapshot.value = {
      ...silesia,
      tokens: [],
      cells: [{ kind: 'revealed', background: '/ground.png', ...cell }],
    };
    await nextTick();
    await hover(MOUNTAIN);

    expect([title(), count()]).toEqual(['Boulder', '×0']);
    expect(find('hex-info-count')?.classList).toContain('is-depleted');
    expect(card()?.textContent).toContain('The boulders are gone.');
    expect(card()?.textContent).not.toContain('Can be mined');
    expect(find('hex-info-action-cost')).toBeNull();
  });
});

describe('the card closes', () => {
  beforeEach(async () => {
    await hover(DOOR);
    expect(card()).not.toBeNull();
  });

  it('REQ-HOVER-004 when the cursor leaves the cell', async () => {
    renderer.onCellLeave();

    await vi.waitFor(() => expect(card()).toBeNull());
  });

  it('REQ-HOVER-004 on a click', async () => {
    find('hex-board-canvas')!.click();

    await vi.waitFor(() => expect(card()).toBeNull());
  });

  it('REQ-HOVER-004 on a board change to a board with a token on the same cell', async () => {
    const next = boardOf('silesia');
    snapshot.value = { ...next, tokens: [heroTokenAt(DOOR)] };

    await vi.waitFor(() => expect(card()).toBeNull());
  });

  it('REQ-HOVER-004 when the Book of Will opens', async () => {
    knowledgePanelMode.value = 'hall';

    await vi.waitFor(() => expect(card()).toBeNull());
  });

  it('REQ-HOVER-004 under an open overlay', async () => {
    useOverlayStore().openOverlay('settings');

    await vi.waitFor(() => expect(card()).toBeNull());
  });
});

describe('the ring token covers a cell', () => {
  beforeEach(async () => {
    await hover(DOOR);
    expect(card()).not.toBeNull();
    ring.takeNext(DOOR);
    await hover(DOOR);
  });

  it('REQ-HOVER-005 the covered token shows no card', async () => {
    await vi.waitFor(() => expect(card()).toBeNull());
  });

  it('REQ-HOVER-005 the card shows again after the ring closes', async () => {
    await vi.waitFor(() => expect(card()).toBeNull());

    ring.putBack();
    await hover(DOOR);

    expect(find('hex-info-seal')?.dataset.state).toBe('interactable');
  });

  it('REQ-HOVER-005 a token on another cell keeps its card', async () => {
    const tree = { ...heroTokenAt(FAR_CELL), id: 'far-tree', kind: 'tree' };
    snapshot.value = { ...snapshot.value!, tokens: [...snapshot.value!.tokens, tree] };

    await hover(FAR_CELL);

    await vi.waitFor(() => expect(title()).toBe('Tree'));
  });
});
