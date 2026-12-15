import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type HexMapModel from '@hexoflat/engine/map/models/hex-map-model';
import type { IHexTile } from '@hexoflat/engine/map/models/hex-tile-model';
import { coordinateKey, getHexNeighbors, hexDistance } from '@hexoflat/engine/utils/hex-utils';
import { sha256Hex } from '@hexoflat/engine/utils/hash/sha256';
import { HEXOBJECT_KEYS } from '@hexoflat/engine/registry/hexobjects-registry';
import type { LocationKey } from '@hexoflat/engine/registry/location-key';
import { fogInventory } from '@hexoflat/engine/map/hero-fog-test-setup';
import { ensurePresence, type WorldCommandResult } from '@/services/inventory/inventory-sync';
import { installTravelledWorlds, travelOnServer } from '@/services/world/served-world';
import {
  fakeEnsureWorld,
  fakeInventoryRow,
  fakePlaceHero,
} from '@/test-support/fake-player-server';
import { fakeStandIn, seedFakeSession } from '@/test-support/fake-session';
import { crossExitIfStanding } from '@/composables/use-board-crossing';
import { usePortal } from '@/composables/use-portal';
import { useTileClick } from '@/composables/use-tile-click';
import { useHeroInventoryStore } from './hero-inventory-store';
import { useHeroStore } from './hero-store';
import { useWorldMapStore } from './world-map-store';

vi.mock('@/services/player/player-socket', async () =>
  (await import('@/test-support/fake-player-server')).fakePlayerSocketModule(),
);
vi.mock('@/services/world/location-navigator', () => ({
  navigateToLocation: vi.fn(),
  isViewingOtherWorldLocation: vi.fn(() => false),
  isViewingWorldLocation: vi.fn(() => false),
  routeToLocation: vi.fn(async () => {}),
  replaceLocationRoute: vi.fn(async () => {}),
}));

const HERO = 'hero-fog';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function tilesOf(): IHexTile[] {
  return (useWorldMapStore().map as HexMapModel | null)?.tiles ?? [];
}

function digest(entries: string[]): string {
  return `${entries.length}:${sha256Hex(entries.sort().join('|')).slice(0, 12)}`;
}

function onScreen(tile: IHexTile): boolean {
  const object = useWorldMapStore().getTileToken(tile);
  return !!object && (tile.isRevealed || !!object.alwaysVisible);
}

function frame() {
  const tiles = tilesOf();
  const hero = useHeroStore().heroCoordinates;
  return {
    location: useWorldMapStore().currentLocationKey,
    hero: hero ? coordinateKey(hero) : null,
    revealed: digest(tiles.filter((t) => t.isRevealed).map((t) => coordinateKey(t.coordinates))),
    tokens: digest(
      tiles
        .filter(onScreen)
        .map(
          (t) =>
            `${useWorldMapStore().getTileToken(t)!.hexobjectKey}@${coordinateKey(t.coordinates)}`,
        ),
    ),
  };
}

async function recorded(action: () => Promise<unknown>) {
  await action();
  const replied = frame();
  await settle();
  return { ...replied, revealedLater: JSON.stringify(frame()) !== JSON.stringify(replied) };
}

function start(fogBonus: number) {
  setActivePinia(createPinia());
  let uuid = 0;
  vi.spyOn(crypto, 'randomUUID').mockImplementation(
    () => `00000000-0000-4000-8000-${String((uuid += 1)).padStart(12, '0')}` as const,
  );
  vi.stubGlobal('navigator', { locks: { request: (_key: string, run: () => unknown) => run() } });
  const hero = useHeroStore();
  hero.hero.id = HERO;
  seedFakeSession(HERO, { will: 400, skills: { a_crest: 1, a_teleport: 6 } });
  if (fogBonus) fakeInventoryRow().state.equip = { ...fogInventory(fogBonus).equip };
  hero.loadKnowledge();
  return { hero, world: useWorldMapStore() };
}

function standIn(locationKey: LocationKey, fogBonus: number) {
  const started = start(fogBonus);
  fakeStandIn(locationKey);
  started.world.goToLocation(locationKey);
  return started;
}

function tileAt(at: { columnIndex: number; rowIndex: number }) {
  return tilesOf().find((t) => coordinateKey(t.coordinates) === coordinateKey(at));
}

function freeNeighbour(from: { columnIndex: number; rowIndex: number }, avoid: Set<string>) {
  return getHexNeighbors(from).find((at) => {
    const tile = tileAt(at);
    return (
      tile?.isRevealed &&
      tile.terrain === 'ground' &&
      !tile.tokenId &&
      !tile.exit &&
      !avoid.has(coordinateKey(at))
    );
  })!;
}

async function walk(steps: number) {
  const hero = useHeroStore();
  const visited = new Set([coordinateKey(hero.heroCoordinates!)]);
  const frames = [];
  for (let i = 0; i < steps; i++) {
    const target = freeNeighbour(hero.heroCoordinates!, visited);
    visited.add(coordinateKey(target));
    frames.push(await recorded(() => hero.moveHeroTo(target)));
  }
  return frames;
}

async function clickFog() {
  const hero = useHeroStore().heroCoordinates!;
  const fogged = tilesOf().filter((t) => !t.isRevealed);
  const adjacent = fogged.filter((t) => hexDistance(hero, t.coordinates) === 1);
  const far = fogged.sort(
    (a, b) => hexDistance(hero, a.coordinates) - hexDistance(hero, b.coordinates),
  )[0];
  const click = useTileClick();
  const clicked = await recorded(() => click.handleTileClick(far));
  return { foggedNeighbours: adjacent.length, clicked };
}

async function crossNorth() {
  const world = useWorldMapStore();
  const hero = useHeroStore();
  const exit = tilesOf().find((t) => t.exit === 'N')!;
  await ensurePresence({ locationKey: world.currentLocationKey, mapId: world.currentMapId! });
  fakePlaceHero(exit.coordinates);
  hero.heroCoordinates = { ...exit.coordinates };
  return recorded(() => crossExitIfStanding());
}

async function enterGate() {
  const world = useWorldMapStore();
  const hero = useHeroStore();
  const gate = tilesOf().find(
    (t) => useWorldMapStore().getTileToken(t)?.hexobjectKey === HEXOBJECT_KEYS.HOMELAND_GATE,
  )!;
  const beside = getHexNeighbors(gate.coordinates).find((at) => {
    const tile = tileAt(at);
    return tile && !tile.tokenId && !tile.exit && tile.terrain === 'ground';
  })!;
  const at = { locationKey: world.currentLocationKey, mapId: world.currentMapId! };
  await ensurePresence(at);
  fakePlaceHero(beside);
  hero.heroCoordinates = { ...beside };
  return recorded(async () => {
    const result = await travelOnServer(
      { ...at, from: beside },
      { kind: 'gate', coordinates: gate.coordinates },
    );
    world.applyWorldResult(result);
    const to = installTravelledWorlds(result);
    if (to) world.goToLocation(to);
  });
}

async function portalHome() {
  const hero = useHeroStore();
  useHeroInventoryStore().hydrate();
  useHeroInventoryStore().putToInventory(HEXOBJECT_KEYS.RETURN_SCROLL, 1);
  const portal = usePortal();
  const opened = await portal.openPortal(freeNeighbour(hero.heroCoordinates!, new Set()));
  expect(opened.ok).toBe(true);
  return recorded(() => portal.enterPortal());
}

async function respawnInCamp() {
  fakeStandIn('camping');
  const camp = fakeEnsureWorld('camping');
  const result = {
    ok: true,
    tileDiffs: [],
    events: [],
    effects: [],
    engagement: null,
    steps: [],
    serverNowMs: null,
    travel: { locationKey: 'camping', world: camp },
  } as unknown as WorldCommandResult;
  return recorded(() => useWorldMapStore().respawnHeroAtCamping(result));
}

describe.each([0, 2])('STATIC-BOARD:fog what the player sees, fog bonus %s', (bonus) => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('login entry, steps and clicks on fog in Silesia', async () => {
    const { world } = start(bonus);
    fakeStandIn('silesia');
    const entry = await recorded(() => Promise.resolve(world.bootstrapWorld()));
    const steps = await walk(3);
    const click = await clickFog();
    expect({ entry, steps, click }).toMatchSnapshot();
  });

  it('edge crossing, then gate from the camp', async () => {
    standIn('silesia', bonus);
    const crossed = await crossNorth();
    const north = await walk(2);
    standIn('camping', bonus);
    const gate = await enterGate();
    expect({ crossed, north, gate }).toMatchSnapshot();
  });

  it('portal arrival and respawn in the camp', async () => {
    standIn('silesia', bonus);
    const portal = await portalHome();
    standIn('silesia', bonus);
    const respawn = await respawnInCamp();
    expect({ portal, respawn }).toMatchSnapshot();
  });
});
