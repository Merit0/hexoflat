import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, nextTick, toRaw, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { EHexActionType } from '@hexoflat/engine/enums/hex-action-type';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { i18n } from '@/i18n';
import { useTileClick } from '@/composables/use-tile-click';
import { useWillPricing } from '@/composables/use-will-pricing';
import { answerEffortStep, effortQuestion, needsEffortStep } from '@/composables/use-effort-step';
import { effortChallenge } from '@/services/effort/effort-projection';
import { applyProgress, endPlayerSession } from '@/services/inventory/inventory-sync';
import { fakeProgressRow, fakeStoredWorld, sentCommands } from '@/test-support/fake-player-server';
import { fakeStandIn, holdServedWorld, seedFakeSession } from '@/test-support/fake-session';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import EffortStepPanel from './effort-step-panel.vue';
import { NO_GEAR } from '@hexoflat/engine/map/hero-fog-test-setup';
import { fixtureTokenId } from '@hexoflat/engine/boards/token-ids-test-setup';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
  routeToLocation: vi.fn(() => Promise.resolve()),
  replaceLocationRoute: vi.fn(() => Promise.resolve()),
}));

const HERO = 'hero-1';

let app: App;
let host: HTMLElement;

const element = <T extends HTMLElement>(id: string) =>
  host.querySelector<T>(`[data-testid="${id}"]`);
const tileAt = (map: HexMapModel, at: IHexCoordinates) =>
  map.tiles.find(
    ({ coordinates }) =>
      coordinates.columnIndex === at.columnIndex && coordinates.rowIndex === at.rowIndex,
  );

function walkable(map: HexMapModel, from: IHexCoordinates): IHexCoordinates[] {
  return getHexNeighbors(from).filter((hex) => {
    const tile = tileAt(map, hex);
    return !!tile && tile.isRevealed && !tile.tokenId && tile.terrain === 'ground';
  });
}

function standWithWill(will: number, locationKey: 'silesia' | 'camping' = 'silesia') {
  const pinia = createPinia();
  setActivePinia(pinia);
  const hero = useHeroStore();
  hero.hero.id = HERO;
  seedFakeSession(HERO, { will });
  hero.loadKnowledge();
  if (locationKey === 'silesia') {
    holdServedWorld(
      createServerWorld('silesia', 'silesia-map', 'expedition-seed', HERO, NO_GEAR, testGame()),
    );
  }
  fakeStandIn(locationKey);
  const world = useWorldMapStore();
  world.goToLocation(locationKey);
  app.use(pinia).use(i18n).mount(host);
  const map = world.map as HexMapModel;
  return { hero, world, map, from: { ...hero.heroCoordinates! } };
}

async function click(map: HexMapModel, at: IHexCoordinates) {
  await useTileClick().handleTileClick(tileAt(map, at)!);
  await nextTick();
}

function storedAnswer(): number {
  return fakeProgressRow().state.effort!.open!.answer;
}

async function submit(text: string) {
  const input = element<HTMLInputElement>('effort-step-answer')!;
  input.value = text;
  input.dispatchEvent(new Event('input'));
  await nextTick();
  element('effort-step')!.dispatchEvent(new Event('submit', { cancelable: true }));
}

describe('an effort step in the browser', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
    i18n.global.locale.value = 'en';
    host = document.createElement('div');
    document.body.appendChild(host);
    app = createApp(EffortStepPanel);
  });
  afterEach(() => {
    app.unmount();
    host.remove();
    endPlayerSession();
  });

  it('a click on an adjacent hex at zero Will opens the question and moves nobody', async () => {
    const { hero, map, from } = standWithWill(0);
    const [target] = walkable(map, from);
    await click(map, target);
    const { lhs, rhs, operation } = effortChallenge.value!.question;
    expect(element('effort-step-question')!.textContent.trim()).toBe(
      `${lhs} ${operation === 'multiply' ? '×' : '÷'} ${rhs} = ?`,
    );
    expect(effortChallenge.value!.target).toEqual(target);
    expect(JSON.stringify(effortChallenge.value)).not.toContain('answer');
    expect(hero.heroCoordinates).toEqual(from);
  });

  it('a correct answer moves the hero one hex, for free, and closes the panel', async () => {
    const { hero, map, from } = standWithWill(0);
    const [target] = walkable(map, from);
    await click(map, target);
    await submit(String(storedAnswer()));
    await vi.waitFor(() => expect(hero.heroCoordinates).toEqual(target));
    await nextTick();
    expect(element('effort-step')).toBeNull();
    expect(fakeStoredWorld('silesia-map')!.heroCoordinates).toEqual(target);
    expect(hero.knowledge!.current).toBe(0);
    expect(hero.hero.heroSteps).toBe(1);
    expect(hero.isHeroMoving).toBe(false);
  });

  it('a wrong answer keeps the hero, says so in the banner and asks a new question', async () => {
    const { hero, map, from } = standWithWill(0);
    await click(map, walkable(map, from)[0]);
    const first = effortChallenge.value!;
    await submit(String(storedAnswer() + 1));
    await vi.waitFor(() => expect(effortChallenge.value!.challengeId).not.toBe(first.challengeId));
    await vi.waitFor(() => expect(useHeroToolStore().actionMessage).toBe('Not quite. Try again'));
    expect(effortChallenge.value!.question).not.toEqual(first.question);
    expect(effortChallenge.value!.target).toEqual(first.target);
    expect(hero.heroCoordinates).toEqual(from);
    expect(element<HTMLInputElement>('effort-step-answer')!.value).toBe('');
  });

  it('only whole numbers can be sent', async () => {
    const { map, from } = standWithWill(0);
    await click(map, walkable(map, from)[0]);
    const before = sentCommands.length;
    for (const text of ['', '4a', '-4', '1.5']) {
      await submit(text);
      expect(element<HTMLButtonElement>('effort-step-submit')!.disabled).toBe(true);
    }
    expect(sentCommands).toHaveLength(before);
  });

  it('a second click on the same hex keeps the example, another hex asks a new one', async () => {
    const { map, from } = standWithWill(0);
    const [one, two] = walkable(map, from);
    await click(map, one);
    const first = effortChallenge.value!.challengeId;
    element('effort-step-cancel')!.click();
    await nextTick();
    expect(element('effort-step')).toBeNull();
    await click(map, one);
    expect(effortQuestion.value!.challengeId).toBe(first);
    await click(map, two);
    expect(effortQuestion.value!.challengeId).not.toBe(first);
    expect(effortQuestion.value!.target).toEqual(two);
  });

  it('Escape, the hand and another map close the panel', async () => {
    const { world, map, from } = standWithWill(0);
    const [target] = walkable(map, from);
    const closes = [
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })),
      () => useHeroToolStore().useTool(HEXOBJECT_KEYS.HAND, from),
    ];
    for (const close of closes) {
      await click(map, target);
      expect(element('effort-step')).not.toBeNull();
      close();
      await nextTick();
      expect(element('effort-step')).toBeNull();
    }
    useHeroToolStore().stopTool();
    await click(map, target);
    world.currentMapId = 'elsewhere';
    await nextTick();
    expect(element('effort-step')).toBeNull();
  });

  it('Will that comes back closes the panel', async () => {
    const { hero, map, from } = standWithWill(0);
    await click(map, walkable(map, from)[0]);
    applyProgress({ revision: 99, state: { knowledge: { ...hero.knowledge!, current: 5 } } });
    await nextTick();
    expect(element('effort-step')).toBeNull();
  });

  it('a stale challenge is refused with a text and moves nobody', async () => {
    const { hero, map, from } = standWithWill(0);
    await click(map, walkable(map, from)[0]);
    fakeProgressRow().state.effort!.open = null;
    await answerEffortStep(1);
    expect(useHeroToolStore().actionMessage).toBe(i18n.global.t('effort.gone'));
    expect(hero.heroCoordinates).toEqual(from);
    expect(effortQuestion.value).toBeNull();
    expect(hero.isHeroMoving).toBe(false);
  });

  it('one Will is enough for a plain step, with no question', async () => {
    const { hero, map, from } = standWithWill(1);
    const [target] = walkable(map, from);
    await click(map, target);
    expect(hero.heroCoordinates).toEqual(target);
    expect(sentCommands.map(({ command }) => command.type)).not.toContain('REQUEST_EFFORT_STEP');
  });

  it('the camp never asks: steps there are free', async () => {
    const { hero, map, from } = standWithWill(0, 'camping');
    const [target] = walkable(map, from);
    expect(needsEffortStep(target)).toBe(false);
    await click(map, target);
    expect(hero.heroCoordinates).toEqual(target);
  });

  it('a far hex and a blocked hex open no question', () => {
    const { map, from } = standWithWill(0);
    const [near, other] = walkable(map, from);
    const far = getHexNeighbors(near).find(
      (hex) =>
        !!tileAt(map, hex) &&
        !getHexNeighbors(from).some(
          (n) => n.columnIndex === hex.columnIndex && n.rowIndex === hex.rowIndex,
        ) &&
        (hex.columnIndex !== from.columnIndex || hex.rowIndex !== from.rowIndex),
    )!;
    expect(needsEffortStep(far)).toBe(false);
    putTestToken(
      toRaw(map),
      toRaw(tileAt(map, other)!),
      HexObjectFactory.create(fixtureTokenId(HEXOBJECT_KEYS.TREE, other), HEXOBJECT_KEYS.TREE),
    );
    expect(needsEffortStep(other)).toBe(false);
  });

  it('a priced action at zero Will says that Will is required, with some Will left it is short', () => {
    const { hero, map, from } = standWithWill(0);
    const gate = tileAt(map, walkable(map, from)[0])!;
    putTestToken(
      toRaw(map),
      toRaw(gate),
      HexObjectFactory.create(
        fixtureTokenId(HEXOBJECT_KEYS.CAVE_ENTRANCE, gate.coordinates),
        HEXOBJECT_KEYS.CAVE_ENTRANCE,
      ),
    );
    const pricing = useWillPricing();
    expect(
      pricing.canAfford(pricing.costOf(map.tokenAt(gate.coordinates), EHexActionType.ENTER)),
    ).toBe(false);
    expect(pricing.shortageText()).toBe('Will required');
    hero.knowledge = { ...hero.knowledge!, current: 1 };
    expect(pricing.shortageText()).toBe('Not enough Will');
  });
});
