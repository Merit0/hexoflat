import { beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import { useGameEventsStore } from '@/stores/game-events-store';
import { PlayerSocket, type PlayerEnvelope } from '@/services/player/player-socket';
import { i18n } from '@/i18n';
import { coordinateKey } from '@hexoflat/engine/utils/hex-utils';
import { askEffortStep, answerEffortStep, closeEffortStep } from './use-effort-step';
import { useWorldCellClick } from './use-board-crossing';
import { fakeBoardSnapshot, fakeStandAt, seedFakeSession } from '@/test-support/fake-session';
import {
  fakeConnector,
  fakePresence,
  fakeProgressRow,
  sentCommands,
} from '@/test-support/fake-player-server';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);

const { routeToLocation } = vi.hoisted(() => ({ routeToLocation: vi.fn() }));

vi.mock('@/services/world/location-navigator', () => ({
  routeToLocation,
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
}));

beforeEach(() => {
  vi.restoreAllMocks();
  routeToLocation.mockReset();
  setActivePinia(createPinia());
  closeEffortStep();
});

function approachConnector(will: number) {
  seedFakeSession('hero-cross', { will });
  const { target, from } = fakeConnector('silesia', 'N');
  fakeStandAt('silesia', from);
  const world = useWorldMapStore();
  world.goToLocation('silesia');
  return { world, target };
}

it('REQ-BOARD-013 one click sends one WORLD_MOVE_TO and installs the destination snapshot', async () => {
  const { world, target } = approachConnector(20);
  const click = useWorldCellClick(askEffortStep);
  const originMapId = world.currentMapId;

  await click(target);

  expect(sentCommands.map(({ command }) => command)).toEqual([
    {
      type: 'WORLD_MOVE_TO',
      payload: { heroId: 'hero-cross', expectedMapId: originMapId, target },
    },
  ]);
  expect(world.snapshot).toEqual(fakeBoardSnapshot('silesia-north'));
  expect(useHeroStore().heroCoordinates).toEqual(fakePresence()?.coordinates);
  expect(routeToLocation).toHaveBeenCalledWith('silesia-north');
});

it('REQ-MOVE-45 REQ-BOARD-013 a correct effort answer installs the neighbour without a travel command', async () => {
  const { world, target } = approachConnector(0);
  await askEffortStep(target);
  const answer = fakeProgressRow().state.effort!.open!.answer;

  await answerEffortStep(answer);

  expect(sentCommands.map(({ command }) => command.type)).toEqual([
    'REQUEST_EFFORT_STEP',
    'ANSWER_EFFORT_STEP',
  ]);
  const destination = fakeBoardSnapshot('silesia-north');
  expect(destination.reach.size).toBeGreaterThan(0);
  expect(world.snapshot).toEqual(destination);
  expect(routeToLocation).toHaveBeenCalledWith('silesia-north');
});

it('REQ-MOVE-45 a correct effort answer replaces reach through the walk reducer on the same board', async () => {
  const { world } = approachConnector(0);
  const before = world.snapshot!;
  const target = before.cells.find(
    (cell) =>
      cell.kind === 'revealed' &&
      cell.mapConnector === null &&
      before.reach.get(coordinateKey(cell.coordinates))?.steps === 1,
  )!.coordinates;
  await askEffortStep(target);
  const answer = fakeProgressRow().state.effort!.open!.answer;

  await answerEffortStep(answer);

  const after = fakeBoardSnapshot('silesia');
  expect(world.snapshot?.boardId).toBe(before.boardId);
  expect(world.snapshot?.heroCoordinates).toEqual(target);
  expect(after.reach.size).toBeGreaterThan(0);
  expect(world.snapshot?.reach).toEqual(after.reach);
  expect(world.snapshot?.reach).not.toEqual(before.reach);
  expect(routeToLocation).not.toHaveBeenCalled();
});

it('REQ-BOARD-013 clicking a hidden cell sends nothing', async () => {
  const { world } = approachConnector(20);
  const hidden = world.snapshot!.cells.find(({ kind }) => kind === 'hidden')!;
  const click = useWorldCellClick(askEffortStep);

  await click(hidden.coordinates);

  expect(sentCommands).toEqual([]);
});

it('REQ-BOARD-013 shows a coded walk refusal through the action banner', async () => {
  const { target } = approachConnector(20);
  const send = Reflect.get(PlayerSocket.prototype, 'sendWorld');
  vi.spyOn(PlayerSocket.prototype, 'sendWorld').mockImplementationOnce(async function (
    this: PlayerSocket,
    envelope: PlayerEnvelope,
  ) {
    const response = await send.call(this, envelope);
    return {
      ...response,
      travel: undefined,
      reach: [],
      walk: {
        steps: [{ coordinates: target, revealed: [] }],
        stopReason: 'TRAVEL_REFUSED',
        code: 'TEST_REFUSAL',
      },
    };
  });

  await useWorldCellClick(askEffortStep)(target);

  expect(useHeroToolStore().actionMessage).toBe(
    i18n.global.t('moveBlocked.refusedWithCode', { code: 'TEST_REFUSAL' }),
  );
});

it('REQ-BOARD-013 crossing a connector leaves the action banner empty', async () => {
  const { target } = approachConnector(20);

  await useWorldCellClick(askEffortStep)(target);

  expect(useHeroToolStore().actionMessage).toBeNull();
});

function crossingWithEffects() {
  const send = Reflect.get(PlayerSocket.prototype, 'sendWorld');
  return vi.spyOn(PlayerSocket.prototype, 'sendWorld').mockImplementationOnce(async function (
    this: PlayerSocket,
    envelope: PlayerEnvelope,
  ) {
    const response = await send.call(this, envelope);
    return {
      ...response,
      effects: [
        { kind: 'log', source: 'world', text: 'first step' },
        { kind: 'log', source: 'world', text: 'second step' },
      ],
    };
  });
}

it('REQ-BOARD-013 replays the walk effects before installing the destination', async () => {
  const { world, target } = approachConnector(20);
  crossingWithEffects();
  const push = vi.spyOn(useGameEventsStore(), 'push');
  const swap = vi.spyOn(world, 'swapMap');

  await useWorldCellClick(askEffortStep)(target);

  expect(push.mock.calls.slice(0, 2)).toEqual([
    ['world', 'first step', 'ACTION'],
    ['world', 'second step', 'ACTION'],
  ]);
  expect(push.mock.invocationCallOrder[1]).toBeLessThan(swap.mock.invocationCallOrder[0]);
});
