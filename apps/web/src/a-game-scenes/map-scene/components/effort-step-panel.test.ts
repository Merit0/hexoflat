import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createApp, h, nextTick, type App } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { createServerWorld } from '@hexoflat/engine/world/hero-presence-test-setup';
import { HexObjectFactory } from '@hexoflat/engine/factory/hex-object-factory';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { IHexCoordinates } from '@hexoflat/engine/map/interfaces/hex-tile-config-interface';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { isEnterableTile } from '@hexoflat/engine/hero-movement/move-planner';
import { i18n } from '@/i18n';
import { answerEffortStep, effortQuestion } from '@/composables/use-effort-step';
import { useMapToolRing } from '@/composables/use-map-tool-ring';
import { effortChallenge } from '@/services/effort/effort-projection';
import { applyProgress, endPlayerSession } from '@/services/inventory/inventory-sync';
import {
  fakeConnector,
  fakeProgressRow,
  fakeStoredWorld,
  sentCommands,
} from '@/test-support/fake-player-server';
import { registerWalkPlayback } from '@/services/world/served-world';
import { PlayerSocket, type PlayerEnvelope } from '@/services/player/player-socket';
import {
  fakeBoardSnapshot,
  fakeStandAt,
  fakeStandIn,
  holdServedWorld,
  seedFakeSession,
} from '@/test-support/fake-session';
import { useHeroStore } from '@/stores/hero-store';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import WorldMapBoard from './world-map-board.vue';
import { NO_GEAR } from '@hexoflat/engine/world/hero-sight-test-setup';
import { fixtureTokenId } from '@hexoflat/engine/world/token-ids-test-setup';
import { putTestToken, testGame } from '@hexoflat/engine/world/game-boards-test-setup';
import { heroCellOf } from '@hexoflat/engine/world/hero-presence';
import { exploreBoard } from '@hexoflat/engine/world/exploration-test-setup';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
  routeToLocation: vi.fn(() => Promise.resolve()),
  replaceLocationRoute: vi.fn(() => Promise.resolve()),
}));
vi.mock('@/render/use-hex-board', () => ({
  useHexBoard: ({ onCellClick }: { onCellClick: typeof clickCell }) => {
    clickCell = onCellClick;
  },
}));

const HERO = 'hero-1';

let app: App | undefined;
let host: HTMLElement;
let clickCell: (at: IHexCoordinates) => void;

const element = <T extends HTMLElement>(id: string) =>
  host.querySelector<T>(`[data-testid="${id}"]`);
const tileAt = (map: HexMapModel, at: IHexCoordinates) =>
  map.cells.find(({ coordinates }) => coordinateKey(coordinates) === coordinateKey(at));

function walkable(map: HexMapModel, from: IHexCoordinates): IHexCoordinates[] {
  return getHexNeighbors(from).filter((at) => isEnterableTile(map, at));
}

function standWithWill(will: number, locationKey: 'silesia' | 'camping' = 'silesia') {
  const pinia = createPinia();
  setActivePinia(pinia);
  const hero = useHeroStore();
  hero.hero.id = HERO;
  seedFakeSession(HERO, { will });
  hero.loadKnowledge();
  const served = createServerWorld(
    locationKey,
    `${locationKey}-map`,
    'expedition-seed',
    HERO,
    NO_GEAR,
    testGame(),
  );
  holdServedWorld(served);
  fakeStandIn(locationKey);
  const world = useWorldMapStore();
  world.goToLocation(locationKey);
  app = createApp({
    setup() {
      useMapToolRing();
      return () =>
        h(WorldMapBoard, { stageElement: null, snapshot: world.snapshot, referenceFrame: null });
    },
  });
  app.use(pinia).use(i18n).mount(host);
  const from = heroCellOf(served)!;
  const [target, alternative] = walkable(served.map, from);
  return { hero, world, map: served.map, from, target, alternative };
}

async function click(at: IHexCoordinates) {
  clickCell(at);
  await vi.waitFor(() => expect(useHeroStore().isHeroMoving).toBe(false));
  await nextTick();
}

function storedAnswer(): number {
  return fakeProgressRow().state.effort!.open!.answer;
}

function holdPlayback() {
  const pending = Promise.withResolvers<void>();
  const play = vi.fn<Parameters<typeof registerWalkPlayback>[0]>(async (_board, _steps, apply) => {
    const destination = apply();
    await pending.promise;
    return destination;
  });
  const unregister = registerWalkPlayback(play);
  return {
    play,
    finish: () => {
      pending.resolve();
      unregister();
    },
  };
}

function standOnRoute(will: number) {
  const { hero, world, map } = standWithWill(will);
  exploreBoard(map);
  const from = { columnIndex: 5, rowIndex: 8 };
  fakeStandAt('silesia', from);
  world.goToLocation('silesia');
  return {
    hero,
    from,
    first: { columnIndex: 6, rowIndex: 8 },
    second: { columnIndex: 7, rowIndex: 8 },
    target: { columnIndex: 8, rowIndex: 8 },
  };
}

async function submit(text: string) {
  const input = element<HTMLInputElement>('effort-step-answer')!;
  input.value = text;
  input.dispatchEvent(new Event('input'));
  await nextTick();
  element('effort-step')!.dispatchEvent(new Event('submit', { cancelable: true }));
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.stubGlobal('navigator', {
    language: 'en',
    locks: { request: (_key: string, run: () => unknown) => run() },
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  i18n.global.locale.value = 'en';
  host = document.createElement('div');
  document.body.appendChild(host);
});
afterEach(() => {
  app?.unmount();
  app = undefined;
  host.remove();
  endPlayerSession();
  vi.unstubAllGlobals();
});

it('REQ-TOOL-07 a click on a cell in reach sends the hero step command', async () => {
  const { first: target } = standOnRoute(20);
  expect(useWorldMapStore().snapshot!.reach.has(coordinateKey(target))).toBe(true);

  await click(target);

  expect(sentCommands.map(({ command }) => command)).toEqual([
    { type: 'WORLD_MOVE_TO', payload: { heroId: HERO, expectedMapId: 'silesia-map', target } },
  ]);
});

it('REQ-TOOL-07 a click on a hidden cell outside reach sends nothing', async () => {
  const { world, from } = standWithWill(20);
  fakeStandAt('silesia', from);
  world.goToLocation('silesia');
  const snapshot = world.snapshot;
  const hidden = snapshot!.cells.find(({ kind }) => kind === 'hidden')!.coordinates;
  expect(snapshot!.reach.size).toBeGreaterThan(0);
  expect(snapshot!.reach.has(coordinateKey(hidden))).toBe(false);

  await click(hidden);

  expect(sentCommands).toEqual([]);
});

it('REQ-DELVE-020 a server refusal for Will requests a question without moving', async () => {
  const { from, target } = standWithWill(0);

  await click(target);

  expect(sentCommands.map(({ command }) => command.type)).toEqual([
    'WORLD_MOVE_TO',
    'REQUEST_EFFORT_STEP',
  ]);
  expect(sentCommands[1].command.payload).toMatchObject({ target });
  const { lhs, rhs, operation } = effortChallenge.value!.question;
  expect(element('effort-step-question')!.textContent.trim()).toBe(
    `${lhs} ${operation === 'multiply' ? '×' : '÷'} ${rhs} = ?`,
  );
  expect(effortChallenge.value!.target).toEqual(target);
  expect(JSON.stringify(effortChallenge.value)).not.toContain('answer');
  expect(useWorldMapStore().heroCell).toEqual(from);
});

it('REQ-DELVE-020 a correct answer applies the confirmed free step', async () => {
  const { hero, world, target } = standWithWill(0);
  await click(target);

  await submit(String(storedAnswer()));
  await vi.waitFor(() => expect(useWorldMapStore().heroCell).toEqual(target));
  await nextTick();

  expect(element('effort-step')).toBeNull();
  expect(sentCommands.map(({ command }) => command.type)).toEqual([
    'WORLD_MOVE_TO',
    'REQUEST_EFFORT_STEP',
    'ANSWER_EFFORT_STEP',
  ]);
  expect(world.heroCell).toEqual(heroCellOf(fakeStoredWorld('silesia-map')!));
  expect(hero.knowledge!.current).toBe(0);
  expect(hero.hero.heroSteps).toBe(1);
  expect(hero.isHeroMoving).toBe(false);
});

it('REQ-MOVE-32 an effort answer crossing a seam applies the destination snapshot', async () => {
  const { world } = standWithWill(0);
  const { from, target } = fakeConnector('silesia', 'N');
  fakeStandAt('silesia', from);
  world.goToLocation('silesia');
  await click(target);

  await answerEffortStep(storedAnswer());

  expect(sentCommands.map(({ command }) => command.type)).toEqual([
    'WORLD_MOVE_TO',
    'REQUEST_EFFORT_STEP',
    'ANSWER_EFFORT_STEP',
  ]);
  expect(world.snapshot).toEqual(fakeBoardSnapshot('silesia-north'));
});

it('REQ-DELVE-020 an effort step reveals the cells returned by the server', async () => {
  const { world, target } = standWithWill(0);
  const snapshot = world.snapshot!;
  const hidden = snapshot.cells.filter((cell) => cell.kind === 'hidden').length;
  await click(target);

  await submit(String(storedAnswer()));

  await vi.waitFor(() => {
    expect(world.snapshot!.cells.filter((cell) => cell.kind === 'hidden').length).toBeLessThan(
      hidden,
    );
  });
});

it('REQ-DELVE-020 a wrong answer keeps the hero and shows the new question', async () => {
  const { from, target } = standWithWill(0);
  await click(target);
  const first = effortChallenge.value!;

  await submit(String(storedAnswer() + 1));
  await vi.waitFor(() => expect(effortChallenge.value!.challengeId).not.toBe(first.challengeId));
  await vi.waitFor(() => expect(useBannerMessageStore().text).toBe('Not quite. Try again'));
  expect(effortChallenge.value!.question).not.toEqual(first.question);
  expect(effortChallenge.value!.target).toEqual(first.target);
  expect(useWorldMapStore().heroCell).toEqual(from);
  expect(element<HTMLInputElement>('effort-step-answer')!.value).toBe('');
});

it.each(['', '4a', '-4', '1.5'])('REQ-DELVE-020 refuses the input %j in the form', async (text) => {
  const { target } = standWithWill(0);
  await click(target);
  const before = sentCommands.length;

  await submit(text);

  expect(element<HTMLButtonElement>('effort-step-submit')!.disabled).toBe(true);
  expect(sentCommands).toHaveLength(before);
});

it('REQ-DELVE-020 reopening the same target keeps the active question', async () => {
  const { target } = standWithWill(0);
  await click(target);
  const first = effortChallenge.value!.challengeId;
  element('effort-step-cancel')!.click();
  await nextTick();
  expect(element('effort-step')).toBeNull();

  await click(target);

  expect(effortQuestion.value!.challengeId).toBe(first);
});

it('REQ-DELVE-020 choosing another target replaces the existing question', async () => {
  const { target: one, alternative: two } = standWithWill(0);
  await click(one);
  const first = effortChallenge.value!.challengeId;

  await click(two);

  expect(effortQuestion.value!.challengeId).not.toBe(first);
  expect(effortQuestion.value!.target).toEqual(two);
});

it.each([
  ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))],
  ['another map', () => useWorldMapStore().goToLocation('camping')],
] as const)('REQ-DELVE-020 %s closes the panel', async (_name, close) => {
  const { target } = standWithWill(0);
  await click(target);
  expect(element('effort-step')).not.toBeNull();

  close();
  await nextTick();

  expect(element('effort-step')).toBeNull();
});

it('REQ-DELVE-020 restored Will closes the panel', async () => {
  const { hero, target } = standWithWill(0);
  await click(target);

  applyProgress({ revision: 99, state: { knowledge: { ...hero.knowledge!, current: 5 } } });
  await nextTick();
  expect(element('effort-step')).toBeNull();
});

it('REQ-DELVE-020 a stale challenge is refused with a localized banner', async () => {
  const { hero, from, target } = standWithWill(0);
  await click(target);
  fakeProgressRow().state.effort!.open = null;

  await answerEffortStep(1);
  expect(useBannerMessageStore().text).toBe(i18n.global.t('effort.gone'));
  expect(useWorldMapStore().heroCell).toEqual(from);
  expect(effortQuestion.value).toBeNull();
  expect(hero.isHeroMoving).toBe(false);
});

it('REQ-DELVE-020 one Will pays for a plain step', async () => {
  const { target } = standWithWill(1);

  await click(target);

  expect(useWorldMapStore().heroCell).toEqual(target);
  expect(sentCommands.map(({ command }) => command.type)).not.toContain('REQUEST_EFFORT_STEP');
});

it('REQ-MOVE-37 TARGET_REACHED leaves the action banner empty', async () => {
  const { target } = standWithWill(1);

  await click(target);

  expect(useBannerMessageStore().text).toBeNull();
});

it('REQ-DELVE-020 a free camp step needs no effort question', async () => {
  const { target } = standWithWill(0, 'camping');

  await click(target);

  expect(useWorldMapStore().heroCell).toEqual(target);
  expect(sentCommands.map(({ command }) => command.type)).toEqual(['WORLD_MOVE_TO']);
});

it('REQ-BOARD-013 clicking the connector under the hero uses the server travel snapshot', async () => {
  const { world, map } = standWithWill(0);
  const { coordinates } = map.cells.find((tile) => tile.mapConnector === 'N')!;
  fakeStandAt('silesia', coordinates);
  world.goToLocation('silesia');
  await nextTick();

  await click(coordinates);

  await vi.waitFor(() => expect(world.currentLocationKey).toBe('silesia-north'));
  expect(sentCommands.map(({ command }) => command.type)).toEqual(['WORLD_MOVE_TO']);
  expect(world.snapshot).toEqual(fakeBoardSnapshot('silesia-north'));
});

it('REQ-MOVE-38 MAP_CONNECTOR leaves the action banner empty after a played step', async () => {
  standWithWill(20);
  const { from, target } = fakeConnector('silesia', 'N');
  fakeStandAt('silesia', from);
  useWorldMapStore().goToLocation('silesia');
  const { play, finish } = holdPlayback();

  try {
    clickCell(target);
    await vi.waitFor(() => expect(play).toHaveBeenCalledOnce());
    expect(play.mock.calls[0][1].map((step) => step.coordinates)).toEqual([target]);
  } finally {
    finish();
    await vi.waitFor(() => expect(useHeroStore().isHeroMoving).toBe(false));
  }
  expect(useBannerMessageStore().text).toBeNull();
});

it('REQ-MOVE-39 a click during movement shows the movement refusal', () => {
  const { hero, target } = standWithWill(0);
  hero.isHeroMoving = true;

  clickCell(target);

  expect(useBannerMessageStore().text).toBe(i18n.global.t('moveBlocked.moving'));
  expect(sentCommands).toHaveLength(0);
});

it('REQ-MOVE-33 a click during walk playback shows the movement refusal', async () => {
  const { hero, target, alternative } = standWithWill(20);
  const { play, finish } = holdPlayback();

  try {
    clickCell(target);
    await vi.waitFor(() => expect(play).toHaveBeenCalledOnce());
    clickCell(alternative);

    expect(useWorldMapStore().heroCell).toEqual(target);
    expect(useBannerMessageStore().text).toBe(i18n.global.t('moveBlocked.moving'));
    expect(sentCommands.map(({ command }) => command.type)).toEqual(['WORLD_MOVE_TO']);
  } finally {
    finish();
    await vi.waitFor(() => expect(hero.isHeroMoving).toBe(false));
  }
});

it('REQ-MOVE-34 a first-step Will refusal offers effort at the server-named cell', async () => {
  const { from, first, target } = standOnRoute(0);

  await click(target);

  expect(sentCommands.map(({ command }) => command.type)).toEqual([
    'WORLD_MOVE_TO',
    'REQUEST_EFFORT_STEP',
  ]);
  expect(sentCommands[1].command.payload).toMatchObject({ target: first });
  expect(effortQuestion.value?.target).toEqual(first);
  expect(useWorldMapStore().heroCell).toEqual(from);
  expect(useBannerMessageStore().text).toBe(i18n.global.t('moveBlocked.noWill'));
});

it('REQ-MOVE-35 exhausting Will mid-route offers effort at the next server-named cell', async () => {
  const { hero, first, second, target } = standOnRoute(1);
  const { play, finish } = holdPlayback();

  try {
    clickCell(target);
    await vi.waitFor(() => expect(play).toHaveBeenCalledOnce());
    expect(useBannerMessageStore().text).toBeNull();
    expect(sentCommands.map(({ command }) => command.type)).toEqual(['WORLD_MOVE_TO']);
  } finally {
    finish();
    await vi.waitFor(() => expect(hero.isHeroMoving).toBe(false));
  }

  expect(sentCommands.map(({ command }) => command.type)).toEqual([
    'WORLD_MOVE_TO',
    'REQUEST_EFFORT_STEP',
  ]);
  expect(sentCommands[1].command.payload).toMatchObject({ target: second });
  expect(effortQuestion.value?.target).toEqual(second);
  expect(useWorldMapStore().heroCell).toEqual(first);
  expect(useBannerMessageStore().text).toBe(i18n.global.t('moveBlocked.noWill'));
});

it('REQ-MOVE-40 a replayed Will refusal keeps the server cell and opens the effort panel', async () => {
  const { from, first, target } = standOnRoute(0);
  const send = Reflect.get(PlayerSocket.prototype, 'sendWorld');
  vi.spyOn(PlayerSocket.prototype, 'sendWorld').mockImplementationOnce(async function (
    this: PlayerSocket,
    envelope: PlayerEnvelope,
  ) {
    return { ...(await send.call(this, envelope)), replayed: true };
  });

  await click(target);

  expect(effortQuestion.value?.target).toEqual(first);
  expect(element('effort-step')).not.toBeNull();
  expect(useWorldMapStore().heroCell).toEqual(from);
});

it('REQ-DELVE-020 a server refusal for a blocked hex opens no question', async () => {
  const { map, target } = standWithWill(0);
  putTestToken(
    map,
    tileAt(map, target)!,
    HexObjectFactory.create(fixtureTokenId(HEXOBJECT_KEYS.TREE, target), HEXOBJECT_KEYS.TREE),
  );

  await click(target);

  expect(sentCommands.map(({ command }) => command.type)).toEqual(['WORLD_MOVE_TO']);
  expect(effortQuestion.value).toBeNull();
});
