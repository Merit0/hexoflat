import { beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { i18n } from '@/i18n';
import type { BoardSnapshot } from '@/services/world/board-snapshot';
import { sentCommands } from '@/test-support/fake-player-server';
import { fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { useBannerMessageStore } from '@/stores/banner-message-store';
import { useWorldMapStore } from '@/stores/world-map-store';
import type { ToolRing } from '@/tool-ring/tool-ring';
import { useTakeOutTool } from './use-take-out-tool';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);

const SCROLL = 'hero-1:0';
const place = vi.fn();
let world: ReturnType<typeof useWorldMapStore>;
const takeOut = (id: string) => useTakeOutTool({ place } as unknown as ToolRing)(id);

function serve(toolUses: BoardSnapshot['toolUses']): void {
  world.swapMap({ kind: 'updated', served: { ...world.snapshot!, toolUses } });
}

beforeEach(() => {
  place.mockClear();
  setActivePinia(createPinia());
  seedFakeSession('hero-1');
  fakeStandIn('camping');
  world = useWorldMapStore();
  world.goToLocation('camping');
});

it('REQ-RETURN-035 lays the scroll on the first place that the server offers', () => {
  const at = { columnIndex: 7, rowIndex: 6 };
  serve([{ toolId: SCROLL, places: [at, { columnIndex: 6, rowIndex: 5 }] }]);

  takeOut(SCROLL);

  expect(place.mock.calls).toEqual([[SCROLL, at]]);
});

it('REQ-RETURN-035 a hand goes to the ring without a place', () => {
  takeOut('hero-1:hand:shield');

  expect(place.mock.calls).toEqual([['hero-1:hand:shield']]);
});

it.each([
  ['BATTLE_OPEN', 'inBattle'],
  ['PORTAL_IN_CAMP', 'scrollInCamp'],
  ['TELEPORT_LOCKED', 'teleportLocked'],
  ['PORTAL_ALREADY_OPEN', 'portalAlreadyOpen'],
  ['NO_PORTAL_SPACE', 'noPortalSpace'],
])('REQ-RETURN-035 the banner tells the served reason %s and sends nothing', (refusal, text) => {
  serve([{ toolId: SCROLL, refusal }]);

  takeOut(SCROLL);

  expect(place).not.toHaveBeenCalled();
  expect(sentCommands).toEqual([]);
  expect(useBannerMessageStore().text).toBe(i18n.global.t(`moveBlocked.${text}`));
});
