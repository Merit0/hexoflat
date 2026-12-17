import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { coordinateKey, getHexNeighbors } from '@hexoflat/engine/utils/hex-utils';
import { i18n } from '@/i18n';
import { useWorldMapStore } from '@/stores/world-map-store';
import { useHeroStore } from '@/stores/hero-store';
import { useHeroToolStore } from '@/stores/hero-tool-store';
import {
  fakeBoardSnapshot,
  fakeStandAt,
  fakeStandIn,
  seedFakeSession,
} from '@/test-support/fake-session';
import { fakePresence, fakeStoredWorldOf, sentCommands } from '@/test-support/fake-player-server';
import { crossExitIfStanding } from './use-board-crossing';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);

const { routeToLocationMock } = vi.hoisted(() => ({ routeToLocationMock: vi.fn() }));

vi.mock('@/services/world/location-navigator', () => ({
  routeToLocation: routeToLocationMock,
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
}));

function standOnConnector(location: 'silesia' | 'silesia-north', side: 'N' | 'S') {
  const held = fakeStoredWorldOf(location)!;
  const at = held.map.tiles.find((tile) => tile.exit === side)!.coordinates;
  fakeStandAt(location, at);
  useWorldMapStore().goToLocation(location);
  return at;
}

describe('crossExitIfStanding', () => {
  beforeEach(() => {
    routeToLocationMock.mockReset();
    setActivePinia(createPinia());
    seedFakeSession('hero-cross');
    fakeStandIn('silesia');
    useWorldMapStore().loadLocationMap('silesia');
  });

  it('REQ-BOARD-013 keeps the confirmed position when the server refuses a crossing away from an exit', async () => {
    const world = useWorldMapStore();
    const snapshot = world.snapshot;

    const crossed = await crossExitIfStanding();

    expect(crossed).toBe(false);
    expect(sentCommands.map(({ command }) => command.type)).toEqual(['WORLD_TRAVEL']);
    expect(world.snapshot).toBe(snapshot);
    expect(useHeroStore().heroCoordinates).toEqual(snapshot?.heroCoordinates);
    expect(routeToLocationMock).not.toHaveBeenCalled();
  });

  it('REQ-BOARD-013 installs the destination snapshot returned for the projected north connector', async () => {
    const world = useWorldMapStore();
    const at = standOnConnector('silesia', 'N');
    const originMapId = world.currentMapId;
    expect(world.snapshot?.cells).toContainEqual(
      expect.objectContaining({ kind: 'revealed', coordinates: at, mapConnector: 'N' }),
    );

    const crossed = await crossExitIfStanding();

    expect(crossed).toBe(true);
    expect(sentCommands.map(({ command }) => command)).toEqual([
      {
        type: 'WORLD_TRAVEL',
        payload: { heroId: 'hero-cross', expectedMapId: originMapId, via: { kind: 'exit' } },
      },
    ]);
    expect(world.currentLocationKey).toBe('silesia-north');
    expect(world.snapshot).toEqual(fakeBoardSnapshot('silesia-north'));
    expect(useHeroStore().heroCoordinates).toEqual(fakePresence()?.coordinates);
    expect(routeToLocationMock).toHaveBeenCalledWith('silesia-north');
  });

  it('REQ-BOARD-013 renders the server arrival beside the exit when crossing back', async () => {
    const world = useWorldMapStore();
    const exit = standOnConnector('silesia', 'N');
    await crossExitIfStanding();
    standOnConnector('silesia-north', 'S');

    const crossed = await crossExitIfStanding();

    expect(crossed).toBe(true);
    expect(world.currentLocationKey).toBe('silesia');
    expect(getHexNeighbors(exit)).toContainEqual(world.snapshot?.heroCoordinates);
  });

  it('REQ-BOARD-013 displays the server battle refusal in the action banner', async () => {
    const world = useWorldMapStore();
    const at = standOnConnector('silesia', 'N');
    fakeStoredWorldOf('silesia')!.engagement = {
      squadId: 'ambush',
      squadIds: ['ambush'],
      ambush: true,
      heroAt: at,
      heroIds: ['hero-cross'],
      startItems: {},
    };

    const crossed = await crossExitIfStanding();

    expect(crossed).toBe(false);
    expect(useHeroToolStore().actionMessage).toBe(i18n.global.t('moveBlocked.inBattle'));
    expect(world.currentLocationKey).toBe('silesia');
    expect(useHeroStore().heroCoordinates).toEqual(at);
  });

  it('REQ-BOARD-013 keeps the current board when the server has no destination for a connector', async () => {
    const world = useWorldMapStore();
    const camp = fakeStoredWorldOf('camping')!;
    const at = camp.heroCoordinates!;
    const tile = camp.map.tiles.find(
      ({ coordinates }) => coordinateKey(coordinates) === coordinateKey(at),
    )!;
    tile.exit = 'N';
    fakeStandAt('camping', at);
    world.goToLocation('camping');

    const crossed = await crossExitIfStanding();

    expect(crossed).toBe(false);
    expect(world.currentLocationKey).toBe('camping');
    expect(routeToLocationMock).not.toHaveBeenCalled();
  });
});
