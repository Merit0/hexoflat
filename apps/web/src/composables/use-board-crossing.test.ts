import { beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useHeroStore } from '@/stores/hero-store';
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

it('REQ-BOARD-013 a correct effort answer installs the neighbour without a travel command', async () => {
  const { world, target } = approachConnector(0);
  await askEffortStep(target);
  const answer = fakeProgressRow().state.effort!.open!.answer;

  await answerEffortStep(answer);

  expect(sentCommands.map(({ command }) => command.type)).toEqual([
    'REQUEST_EFFORT_STEP',
    'ANSWER_EFFORT_STEP',
  ]);
  expect(world.snapshot).toEqual(fakeBoardSnapshot('silesia-north'));
  expect(routeToLocation).toHaveBeenCalledWith('silesia-north');
});

it('REQ-BOARD-013 clicking a hidden cell sends nothing', async () => {
  const { world } = approachConnector(20);
  const hidden = world.snapshot!.cells.find(({ kind }) => kind === 'hidden')!;
  const click = useWorldCellClick(askEffortStep);

  await click(hidden.coordinates);

  expect(sentCommands).toEqual([]);
});
