import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import WorldMapBoard from '@/a-game-scenes/map-scene/components/world-map-board.vue';
import HeroEquipBoard from '@/a-game-scenes/inventory-scene/components/hero-equip-board.vue';
import { inventoryTestApi } from '@/e2e/inventory-hooks';
import { i18n } from '@/i18n';
import { sendInventoryCommand, settleInventorySync } from '@/services/inventory/inventory-sync';
import { locationOfSlotKey } from '@/services/inventory/inventory-moves';
import { useHeroInventoryStore } from '@/stores/hero-inventory-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import { fakeStandAt, seedFakeSession } from '@/test-support/fake-session';
import type { ToolRing } from '@/tool-ring/tool-ring';
import { useMapToolRing } from './use-map-tool-ring';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({ routeToLocation: vi.fn() }));
vi.mock('@/render/use-hex-board', () => ({ useHexBoard: vi.fn() }));

type Slot = 'weapon' | 'shield';
const OTHER = { weapon: 'shield', shield: 'weapon' } as const;
const SLOTS: Slot[] = ['weapon', 'shield'];
const FREE_BAG_SLOT = 'r6c11';

let app: App;
let host: HTMLElement;
let ring: ToolRing;

beforeEach(async () => {
  vi.stubEnv('VITE_E2E_HOOKS', 'true');
  const pinia = createPinia();
  setActivePinia(pinia);
  seedFakeSession('hero-1');
  fakeStandAt('camping', { columnIndex: 9, rowIndex: 7 });
  const world = useWorldMapStore();
  world.goToLocation('camping');
  host = document.createElement('div');
  app = createApp({
    setup() {
      ring = useMapToolRing();
      return () => [
        h(WorldMapBoard, { stageElement: null, snapshot: world.snapshot, referenceFrame: null }),
        h(HeroEquipBoard),
      ];
    },
  });
  app.use(pinia).use(i18n).mount(host);
  await nextTick();
});
afterEach(() => {
  app.unmount();
  localStorage.clear();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const handOf = (slot: Slot) => `hero-1:hand:${slot}`;
const toolHex = () => host.querySelector<HTMLElement>('[data-testid="tool-hex-tile"]');
const shownId = () => toolHex()?.dataset.toolId ?? null;
const slotToken = (slot: Slot) =>
  host.querySelector<HTMLElement>(
    `[data-testid="equip-slot-${slot}"] [data-testid^="equip-token-"]`,
  )!;
const idIn = (slot: Slot) => slotToken(slot).dataset.testid!.replace('equip-token-', '');
const pictureOf = (element: Element) =>
  element.querySelector<HTMLElement>('.tool-icon, .icon')!.style.backgroundImage;

async function grant(type: string): Promise<string> {
  const token = await inventoryTestApi.grantTokenItem({
    type,
    tokenType: 'idol',
    mapTier: 1,
    attributes: [],
  });
  return itemIdOf(token.id);
}

async function grantUnique(): Promise<string> {
  const token = await inventoryTestApi.grantUniqueTokenItem('lantern-eater');
  return itemIdOf(token.id);
}

const itemIdOf = (tokenId: string) =>
  useHeroInventoryStore().items.find(({ token }) => token?.id === tokenId)!.id;

const moveInBrowser = (id: string, slotKey: string) => {
  expect(useHeroInventoryStore().moveItemToSlot(id, slotKey)).toBeNull();
};

async function moveByAnswer(id: string, slotKey: string) {
  const { slotKey: from } = useHeroInventoryStore().items.find((item) => item.id === id)!;
  const payload = { from: locationOfSlotKey(from), to: locationOfSlotKey(slotKey), split: false };
  expect(await sendInventoryCommand('MOVE_ITEM', payload)).toMatchObject({ ok: true });
}

async function equip(id: string, slot: Slot) {
  await moveByAnswer(id, `eq:${slot}`);
  await nextTick();
  expect(idIn(slot)).toBe(id);
}

async function turnWheel(times: number) {
  const seen: (string | null)[] = [];
  for (let turn = 0; turn < times; turn += 1) {
    ring.takeNext(ring.places.value[0]);
    await nextTick();
    seen.push(shownId());
  }
  return seen;
}

async function pressUse(slot: Slot) {
  host.querySelector<HTMLElement>(`[data-testid="equip-token-use-button-${idIn(slot)}"]`)!.click();
  await nextTick();
}

it.each(SLOTS)('REQ-TOOL-64 the wheel goes over an item in %s and the other hand', async (slot) => {
  const sword = await grant('sword');
  await equip(sword, slot);
  const first = slot === 'weapon' ? sword : handOf('weapon');
  const second = slot === 'shield' ? sword : handOf('shield');

  expect(await turnWheel(3)).toEqual([first, second, first]);
});

describe('REQ-TOOL-65 USE puts out the token of its own slot with its own picture', () => {
  it.each(SLOTS)('an item in %s and the hand of the other slot', async (slot) => {
    const shield = await grant('shield');
    await equip(shield, slot);

    await pressUse(slot);
    expect(shownId()).toBe(shield);
    expect(pictureOf(toolHex()!)).toBe(pictureOf(slotToken(slot)));

    await pressUse(OTHER[slot]);
    expect(shownId()).toBe(handOf(OTHER[slot]));
    expect(pictureOf(toolHex()!)).toBe(pictureOf(slotToken(OTHER[slot])));
  });

  it('a unique sword and an ordinary sword keep their different pictures', async () => {
    const unique = await grantUnique();
    await equip(unique, 'weapon');
    const ordinary = await grant('sword');
    await equip(ordinary, 'shield');

    await pressUse('weapon');
    const uniquePicture = pictureOf(toolHex()!);
    expect(shownId()).toBe(unique);
    expect(uniquePicture).toBe(pictureOf(slotToken('weapon')));

    await pressUse('shield');
    expect(shownId()).toBe(ordinary);
    expect(pictureOf(toolHex()!)).toBe(pictureOf(slotToken('shield')));
    expect(pictureOf(toolHex()!)).not.toBe(uniquePicture);
  });
});

it('REQ-TOOL-66 two items of one kind: no hand goes into the ring and the ids are not mixed', async () => {
  const one = await grant('sword');
  await equip(one, 'shield');
  const two = await grant('sword');
  await equip(two, 'weapon');
  expect(one).not.toBe(two);

  expect(await turnWheel(4)).toEqual([two, one, two, one]);
  await pressUse('shield');
  expect(shownId()).toBe(one);
  ring.place(handOf('weapon'));
  await nextTick();
  expect(shownId()).toBe(one);
});

type Move = (id: string, slotKey: string) => void | Promise<void>;
const MOVES: [string, Move][] = [
  ['at once in the browser', moveInBrowser],
  ['by the answer of the server', moveByAnswer],
];

describe.each(MOVES)('REQ-TOOL-67 the slot changes %s', (_name, move) => {
  let sword: string;
  beforeEach(async () => {
    sword = await grant('sword');
    await equip(sword, 'weapon');
    await pressUse('weapon');
    expect(shownId()).toBe(sword);
  });

  const expectAfter = async (check: () => void) => {
    check();
    await settleInventorySync();
    await nextTick();
    check();
  };

  it('taken off: the ring closes and the slot shows its hand', async () => {
    await move(sword, FREE_BAG_SLOT);
    expect(ring.shown.value).toBeNull();
    await nextTick();

    await expectAfter(() => {
      expect(toolHex()).toBeNull();
      expect(idIn('weapon')).toBe(handOf('weapon'));
    });
  });

  it('replaced: the ring closes and the slot shows the new item', async () => {
    const axe = await grant('axe');
    await move(axe, 'eq:weapon');
    expect(ring.shown.value).toBeNull();
    await nextTick();

    await expectAfter(() => {
      expect(toolHex()).toBeNull();
      expect(idIn('weapon')).toBe(axe);
    });
  });

  it('swapped: the ring closes and USE takes the token from its new slot', async () => {
    const shield = await grant('shield');
    await equip(shield, 'shield');
    expect(shownId()).toBe(sword);
    await move(sword, 'eq:shield');
    expect(ring.shown.value).toBeNull();
    await nextTick();

    await expectAfter(() => {
      expect(toolHex()).toBeNull();
      expect([idIn('weapon'), idIn('shield')]).toEqual([shield, sword]);
    });
    await pressUse('shield');
    expect(shownId()).toBe(sword);
  });

  it('only the other slot changed: the tool stays out on its cell', async () => {
    const cell = ring.shown.value!.cell;
    const shield = await grant('shield');

    for (const [slotKey, inShield] of [
      ['eq:shield', shield],
      [FREE_BAG_SLOT, handOf('shield')],
    ]) {
      await move(shield, slotKey);
      expect(ring.shown.value).toEqual({ toolId: sword, cell });
      await nextTick();
      await expectAfter(() => {
        expect(shownId()).toBe(sword);
        expect([idIn('weapon'), idIn('shield')]).toEqual([sword, inShield]);
      });
    }
  });

  it('covered: an item laid over the hand that is out closes the ring', async () => {
    const shield = await grant('shield');
    await pressUse('shield');
    expect(shownId()).toBe(handOf('shield'));

    await move(shield, 'eq:shield');
    expect(ring.shown.value).toBeNull();
    await nextTick();

    await expectAfter(() => {
      expect(toolHex()).toBeNull();
      expect(idIn('shield')).toBe(shield);
    });
  });
});
